/**
 * Where a hook registration's matcher is written: the file the hooks block was
 * read from (`LoadedPlugin.hooksFile`) and the matcher's 1-based line there, so
 * a finding about it can name `file:line` instead of a count.
 *
 * The line is absent for more than one reason, and each is its own fact
 * ({@link SourceLine}): the file could not be read, it is not JSON (a TOML
 * settings file), or it is JSON and the matcher is not written under its
 * event as the loader read it.
 *
 * The text is parsed with TypeScript's JSON parser, which keeps positions
 * (`JSON.parse` does not), and walked by key: the top-level `hooks`, the
 * event, then the first entry of that event whose `matcher` is the string.
 * Nothing is matched against the raw text. `typescript` is loaded on first
 * use (`./typescript-lazy.ts`), and the scan asks only for a finding, so a
 * repository with no dead matcher never loads it.
 *
 * Pure: a read outcome in, a location out. The steps are `effect/Result`
 * values inside; the exported function returns a plain one.
 */
import * as Result from "effect/Result";
import type TS from "typescript";
import type { ReadFailure, ReadOutcome } from "./file-view.js";
import { ts } from "./typescript-lazy.js";

/** The line a matcher is written on, or why there is none. */
export type SourceLine =
  | { readonly kind: "line"; readonly line: number }
  /** The file could not be read: missing, not a file, or unreadable. */
  | { readonly kind: "unread"; readonly failure: ReadFailure }
  /** The file is not JSON (a TOML settings file): it has no JSON position to give. */
  | { readonly kind: "not-json" }
  /** The file is JSON, and no entry of the event has this matcher under a top-level `hooks`. */
  | { readonly kind: "not-found" };

/** Where something is written: a file relative to the scanned root, and its line there. */
export interface SourceLocation {
  readonly path: string;
  readonly line: SourceLine;
}

/** A matcher finding's registration: its file, event and matcher. */
interface Registration {
  readonly path: string;
  readonly event: string;
  readonly matcher: string;
}

/** Every reason a line is not known. */
type Miss = Exclude<SourceLine, { readonly kind: "line" }>;

/** A step's value, or why there is no line. */
type Found<A> = Result.Result<A, Miss>;

/** A parsed JSON file, positions kept. */
type JsonFile = Readonly<TS.JsonSourceFile>;

/**
 * The value of `key` in `node` when it is an object literal: the LAST property
 * of that name, the one `JSON.parse` keeps when a key is written twice.
 */
function valueOf(
  node: Readonly<TS.Expression> | undefined,
  key: string,
): Readonly<TS.Expression> | undefined {
  if (node === undefined || !ts.isObjectLiteralExpression(node))
    return undefined;
  return node.properties
    .filter(
      (p): p is TS.PropertyAssignment =>
        ts.isPropertyAssignment(p) &&
        ts.isStringLiteral(p.name) &&
        p.name.text === key,
    )
    .at(-1)?.initializer;
}

/** Whether `node` is the string literal `text`. */
const isString = (
  node: Readonly<TS.Expression> | undefined,
  text: string,
): boolean =>
  node !== undefined && ts.isStringLiteral(node) && node.text === text;

/** The `matcher` value of the first entry of `entries` whose matcher is `matcher`. */
function matcherIn(
  entries: Readonly<TS.Expression> | undefined,
  matcher: string,
): Readonly<TS.Expression> | undefined {
  if (entries === undefined || !ts.isArrayLiteralExpression(entries))
    return undefined;
  return entries.elements
    .map((entry) => valueOf(entry, "matcher"))
    .find((m) => isString(m, matcher));
}

/** The text of a read, or why there is none. */
// eslint-disable-next-line functional/prefer-immutable-types -- effect/Result is a library class instance; its shape is not ours to freeze.
const textOf = (read: ReadOutcome): Found<string> =>
  read.kind === "text"
    ? Result.succeed(read.text)
    : Result.fail({ kind: "unread", failure: read });

/**
 * The text parsed with positions, once `JSON.parse` accepts it: TypeScript's
 * JSON parser recovers from errors instead of failing, so it cannot say
 * whether the text is JSON at all.
 */
// eslint-disable-next-line functional/prefer-immutable-types -- effect/Result is a library class instance; its shape is not ours to freeze.
const jsonOf = (text: string): Found<JsonFile> =>
  Result.try({
    try: () => {
      JSON.parse(text);
      return ts.parseJsonText("hooks.json", text);
    },
    catch: (): Miss => ({ kind: "not-json" }),
  });

/** The 1-based line of `matcher` under `event` in a parsed hooks file. */
// eslint-disable-next-line functional/prefer-immutable-types -- effect/Result is a library class instance; its shape is not ours to freeze.
function lineIn(file: JsonFile, at: Registration): Found<number> {
  const [top] = file.statements;
  const node = matcherIn(
    valueOf(valueOf(top?.expression, "hooks"), at.event),
    at.matcher,
  );
  return node === undefined
    ? Result.fail({ kind: "not-found" })
    : Result.succeed(
        file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
      );
}

/**
 * Where a matcher finding's registration is written, from the read of its
 * file (`finding.path`): the file, and the line or why there is none.
 */
export function matcherLocation(
  read: ReadOutcome,
  finding: Registration,
): SourceLocation {
  const found = Result.flatMap(Result.flatMap(textOf(read), jsonOf), (file) =>
    lineIn(file, finding),
  );
  return {
    path: finding.path,
    line: Result.isSuccess(found)
      ? { kind: "line", line: found.success }
      : found.failure,
  };
}
