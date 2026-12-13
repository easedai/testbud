import { createRequire } from "node:module";
// ES module: `require` does not exist; this one keeps the lazy, synchronous load.
const require = createRequire(import.meta.url);

/**
 * The ONE module that loads a shell parser — every Bash reader in core
 * (`bash-effects.ts`, `shell-vars.ts`, `command-files.ts`) parses through it.
 *
 * THE PARSER is `sh-syntax/sync`: the WASM build of mvdan/sh's Go parser, with a
 * synchronous `parse(text)` that returns the AST as JSON and throws on bad
 * input.
 *
 * AN ANTI-CORRUPTION LAYER, on purpose. The classifiers read the Go AST's
 * object shape (`Stmts`, `Cmd`, `Args`, a field that is absent
 * when Go left it nil), and their logic is the thing a hook decision rests on.
 * So rather than rewrite every reader against the JSON shape, {@link parseShell}
 * converts the JSON into that shape once:
 *
 * - keys go camelCase → PascalCase (`stmts` → `Stmts`, `type` → `Type`);
 * - a `null` is DROPPED, so a nil field reads `undefined` as it did before;
 * - a position object (`{ offset, line, column }`) is DROPPED — beware that
 *   `ParamExp.dollar` is one, while `SglQuoted.dollar`/`DblQuoted.dollar` are
 *   the booleans the readers see as `Dollar`;
 * - a node's `start`/`end` byte offsets stay, as `Start`/`End`.
 *
 * LAZY, for the same reason the old parser was: this module sits in the import
 * graph of the compiled-hook runtime, and only a Bash predicate ever parses. The
 * package is required on the FIRST parse and memoized, so a file gate never
 * pays for it — `src/hook-runtime-graph.test.ts` asserts `sh-syntax` is absent
 * from a non-Bash decision's module graph.
 */

/**
 * A node of the converted shell AST. Every field is optional because one type
 * stands for every node kind; {@link nodeType} says which kind it is. Only the
 * fields a reader in core uses are named; the rest are still present at run
 * time under their PascalCase names.
 */
export interface ShNode {
  /** The node kind: `File`, `Stmt`, `CallExpr`, `Word`, `Lit`, … */
  readonly Type?: string;
  /** Byte offset of the node's first byte in the parsed source. */
  readonly Start?: number;
  /** Byte offset just past the node's last byte. */
  readonly End?: number;
  // File / Block / Subshell
  readonly Stmts?: readonly ShNode[];
  // Stmt
  readonly Cmd?: ShNode;
  readonly Background?: boolean;
  readonly Negated?: boolean;
  readonly Redirs?: readonly ShRedirect[];
  // CallExpr / DeclClause
  readonly Args?: readonly ShWord[];
  /** Leading `NAME=value` env-assignments prefixing a simple command. */
  readonly Assigns?: readonly ShAssign[];
  /** `Assign`: the variable name, a `Lit` whose `.Value` is the name string. */
  readonly Name?: ShNode;
  /** `DeclClause`: which declaring keyword it is (`export`, `local`, …). */
  readonly Variant?: ShNode;
  // BinaryCmd (and Redirect)
  readonly Op?: number;
  readonly X?: ShNode;
  readonly Y?: ShNode;
  // Word / DblQuoted
  readonly Parts?: readonly ShNode[];
  // Lit / SglQuoted
  readonly Value?: string;
  // ParamExp
  readonly Param?: ShNode;
  /** The subscript of `${a[…]}`: a word, `@` for every element. */
  readonly Index?: ShWord;
  readonly Excl?: boolean;
  readonly Length?: boolean;
  readonly Width?: boolean;
  readonly Slice?: unknown;
  readonly Repl?: unknown;
  readonly Names?: unknown;
  readonly Exp?: unknown;
  /** `$'…'` on a SglQuoted (ANSI-C), `$"…"` on a DblQuoted. */
  readonly Dollar?: boolean;
}

/** A `Word`: the parts that are concatenated into one shell word. */
export interface ShWord extends ShNode {
  readonly Parts: readonly ShNode[];
}

/** A `Redirect` on a `Stmt`. */
export interface ShRedirect extends ShNode {
  readonly Op: number;
  /** The explicit source fd (`2> f` → a Lit "2"); absent when omitted. */
  readonly N?: ShNode;
  /** The redirection target word (`> f` → the word `f`). */
  readonly Word?: ShWord;
}

/** An `Assign` (`NAME=value`), whose `Value` is a word, not a string. */
export interface ShAssign extends Omit<ShNode, "Value"> {
  /** The variable name, a `Lit` whose `.Value` is the name string. */
  readonly Name?: ShNode;
  /** The RHS word; absent for a naked `NAME=` (empty value). */
  readonly Value?: ShWord;
}

/** The outcome of parsing a command: the AST, or why it is not shell. */
export type ShellParse =
  // eslint-disable-next-line local/no-hand-rolled-result -- `effect/Result` would load Effect into every compiled Bash hook, and the hook entry may load no package but its lazy parser (src/hook-entry-effects.test.ts)
  | { readonly kind: "ok"; readonly file: ShNode }
  | { readonly kind: "syntax-error"; readonly message: string };

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface ShSyntaxSync {
  readonly parse: (
    text: string,
    options: { readonly keepComments: boolean },
  ) => unknown;
}

// eslint-disable-next-line functional/no-let -- the memo cell of the lazy parser load; written once, on the first parse
let parser: ShSyntaxSync | undefined;

const isParser = (value: unknown): value is ShSyntaxSync =>
  isObject(value) && typeof value.parse === "function";

function load(): ShSyntaxSync {
  if (parser) return parser;
  const loaded: unknown = require("sh-syntax/sync");
  if (!isParser(loaded))
    throw new Error("sh-syntax/sync loaded without a parse() function");
  parser = loaded;
  return loaded;
}

/**
 * Parse `src` as a Bash script. Every throw — the parser's `ParseError`, and the
 * `RangeError` a deeply nested input such as `$(` × 6000 raises — is a
 * `syntax-error`: a command the parser cannot read is undecidable to every
 * caller, never a crash.
 *
 * @param src - the shell source, exactly as the command line holds it.
 */
export function parseShell(src: string): ShellParse {
  // Outside the `try`: a parser that cannot LOAD is a broken install, not an
  // unparsable command, and must not read as one.
  const sh = load();
  try {
    const file = convert(sh.parse(src, { keepComments: false }));
    return isNode(file)
      ? { kind: "ok", file }
      : { kind: "syntax-error", message: "the parser returned no File node" };
  } catch (error) {
    return { kind: "syntax-error", message: messageOf(error) };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A converted object that names its kind — a node, not a helper record. */
const isNode = (value: unknown): value is ShNode =>
  isObject(value) && typeof value.Type === "string";

/** `{ offset, line, column }`, every one a number: a source position. */
function isPosition(value: unknown): boolean {
  if (!isObject(value)) return false;
  return (
    Object.keys(value).length === 3 &&
    ["offset", "line", "column"].every((k) => typeof value[k] === "number")
  );
}

/** A field the reader shape leaves out: a nil, or a source position. */
const isDropped = (field: unknown): boolean =>
  field === null || isPosition(field);

const pascal = (key: string): string =>
  key.charAt(0).toUpperCase() + key.slice(1);

/** JSON AST → the reader shape: PascalCase keys, no nulls, no positions. */
function convert(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(convert);
  if (!isObject(value)) return value;
  const json = prefixedDeclaration(value) ?? value;
  return Object.fromEntries(
    Object.entries(json)
      .filter(([, field]) => !isDropped(field))
      .map(([key, field]) => [pascal(key), convert(field)]),
  );
}

/** `o[key]` when `o` is an object, else `undefined`. */
const at = (o: unknown, key: string): unknown =>
  isObject(o) ? o[key] : undefined;

const items = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

/**
 * `A=1 export B=2` — a declaring builtin behind a prefix assignment — as the
 * readers have always seen it: a `CallExpr` whose `assigns` hold the prefix and
 * whose `args` are the words `export` `B=2`. The current parser models it as a
 * `DeclClause` carrying the prefix in a new `assigns` field, which would move
 * the prefix from "lasts for one command" to the declaration's own bindings in
 * every reader. Rewritten on the raw JSON, before {@link convert} renames it;
 * `null` for every other node.
 */
function prefixedDeclaration(node: Json): Json | null {
  if (node.type !== "DeclClause" || items(node.assigns).length === 0)
    return null;
  const variant = at(node, "variant");
  return {
    type: "CallExpr",
    start: node.start,
    end: node.end,
    assigns: node.assigns,
    args: [word(variant ? [variant] : []), ...items(node.args).map(argWord)],
  };
}

const word = (parts: readonly unknown[]): Json => ({ type: "Word", parts });
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";
const lit = (value: string): Json => ({ type: "Lit", value });

/**
 * The word a declaration argument is when typed: `B=2` → `Lit("B=2")`, a naked
 * `B` or `-x` → itself. An indexed or array assignment (`B[1]=x`, `B=(1 2)`)
 * becomes an opaque part, which every reader treats as dynamic.
 */
function argWord(assign: unknown): Json {
  if (at(assign, "index") || at(assign, "array"))
    return word([{ type: "ArrayExpr" }]);
  const name = text(at(at(assign, "name"), "value"));
  const value = items(at(at(assign, "value"), "parts"));
  if (at(assign, "naked") === true) return word(name ? [lit(name)] : value);
  return word(joinLit(name + (at(assign, "append") ? "+=" : "="), value));
}

/** `prefix` glued onto the first part when that part is a literal, as the shell lexes it. */
function joinLit(
  prefix: string,
  parts: readonly unknown[],
): readonly unknown[] {
  const [first, ...rest] = parts;
  return at(first, "type") === "Lit"
    ? [lit(prefix + text(at(first, "value"))), ...rest]
    : [lit(prefix), ...parts];
}

/** The node's kind (`"CallExpr"`, `"Lit"`, …), or `""` for no node. */
export function nodeType(node: Readonly<ShNode> | undefined): string {
  return node?.Type ?? "";
}

/**
 * Visit every node under `node` depth-first, in source field order — the
 * semantics of mvdan/sh's `syntax.Walk`: `fn` is called on each TYPED node, and
 * returning `false` skips that node's children. An untyped object on the way
 * (`ParamExp.Exp`, a `Slice`) is descended into without a call.
 *
 * @param node - the root to start from; it is visited first.
 * @param fn - called per node; `false` prunes the subtree below it.
 */
export function walk(node: ShNode, fn: (node: ShNode) => boolean): void {
  visit(node, fn);
}

function visit(value: unknown, fn: (node: ShNode) => boolean): void {
  if (Array.isArray(value)) {
    value.forEach((item) => {
      visit(item, fn);
    });
    return;
  }
  if (!isObject(value)) return;
  if (isNode(value) && !fn(value)) return;
  Object.values(value).forEach((field) => {
    visit(field, fn);
  });
}
