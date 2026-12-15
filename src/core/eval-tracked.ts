/**
 * What an eval lock records besides its spec: the CODE an eval runs, the FILES
 * its own code reads, and the ENV variables it declares — so `testbud eval
 * --check` goes stale when one of them changes instead of replaying the old
 * result. The recording itself is `src/eval-code-recorder.mts` (a preloaded
 * resolve hook, an `fs` and a `process.env` wrapper); the machine side that
 * hashes files is `src/host/eval-tracked.io.ts`. This module is the pure part.
 *
 * Every key is PATH-INDEPENDENT, so a lock recorded on a laptop checks in CI at
 * another path:
 *
 *   - a file inside a package → `pkg:<name>@<version>/<path inside it>`, the
 *     same under npm, pnpm's `.pnpm` store or a workspace hoisted above the
 *     project; its bytes are still hashed, so a patched package is caught;
 *   - any other file → its path from the project root (`../x` outside it).
 *
 * What is deliberately NOT tracked: the Node version (it would stale every lock
 * between two machines), testbud's own code (its version is not an eval input;
 * a behaviour change bumps `evalApiVersion`), and an env variable the eval does
 * not declare (named in a warning, its value never stored). A read through a
 * child process, a worker or a native addon is not seen.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { isAbsolute, relative, sep } from "node:path";
import * as Schema from "effect/Schema";
import * as R from "remeda";
import type TS from "typescript";
import { ts } from "./typescript-lazy.js";

/** The tracked part of a lock: each map is key → short sha256 of the bytes or value. */
export interface TrackedInputs {
  /** The eval's code closure: its file, what it imports, the packages it reaches. */
  readonly code: Readonly<Record<string, string>>;
  /** Project files the eval's own code read while it ran. */
  readonly reads: Readonly<Record<string, string>>;
  /** Each env variable the spec declares (`lock.env`) → the hash of its value. */
  readonly env: Readonly<Record<string, string>>;
  /** Env variables the eval's code read without declaring them: warned, not locked. */
  readonly envUnlocked: readonly string[];
}

/** The schema a lock's `tracked` field is parsed with on read. */
export const TrackedInputsSchema = Schema.Struct({
  code: Schema.Record(Schema.String, Schema.String),
  reads: Schema.Record(Schema.String, Schema.String),
  env: Schema.Record(Schema.String, Schema.String),
  envUnlocked: Schema.Array(Schema.String),
});

/** The schema of `lock.env` on a spec: the env variable names its result depends on. */
export const DeclaredEnvSchema = Schema.Array(Schema.NonEmptyString);

/** A package a file sits in, read from its path. */
export interface PackageAt {
  readonly name: string;
  /** The package's directory (absolute, as given). */
  readonly dir: string;
  /** The file's path inside the package, `/`-separated. */
  readonly inner: string;
}

/**
 * The package `path` sits in: the segment after its LAST `node_modules`
 * (two segments for a `@scope/name`), or undefined outside any package.
 */
export function packageAt(path: string): PackageAt | undefined {
  const parts = path.split(sep);
  const at = parts.lastIndexOf("node_modules");
  if (at < 0 || at + 1 >= parts.length) return undefined;
  const width = parts[at + 1].startsWith("@") ? 2 : 1;
  const end = at + 1 + width;
  if (end >= parts.length) return undefined;
  return {
    name: parts.slice(at + 1, end).join("/"),
    dir: parts.slice(0, end).join(sep),
    inner: parts.slice(end).join("/"),
  };
}

/** The lock key of a package file. */
export function packageKey(pkg: PackageAt, version: string): string {
  return `pkg:${pkg.name}@${version}/${pkg.inner}`;
}

/** The lock key of a file outside any package: its `/`-separated path from `root`. */
export function projectKey(path: string, root: string): string {
  return relative(root, path).split(sep).join("/");
}

/** A parsed `pkg:` key, or undefined for a project key. */
export function parsePackageKey(
  key: string,
):
  | { readonly name: string; readonly version: string; readonly inner: string }
  | undefined {
  if (!key.startsWith("pkg:")) return undefined;
  const body = key.slice("pkg:".length);
  // A scoped name holds one `/` before the version's `@`.
  const at = body.indexOf("@", body.startsWith("@") ? 1 : 0);
  const slash = body.indexOf("/", at);
  if (at < 0 || slash < 0) return undefined;
  return {
    name: body.slice(0, at),
    version: body.slice(at + 1, slash),
    inner: body.slice(slash + 1),
  };
}

/**
 * Every `file:` URL reachable from `entry` over the recorded resolve edges.
 * The walk does not enter a URL `isCut` accepts (testbud's own package), so a
 * module reachable only through testbud is out and one the eval reaches by
 * itself is in. Built-ins and `data:` URLs are never files.
 */
export function closureOf(
  edges: readonly (readonly [string, string])[],
  entry: string,
  isCut: (url: string) => boolean,
): readonly string[] {
  const next = R.mapValues(
    R.groupBy(edges, ([from]) => from),
    (out) => out.map(([, to]) => to),
  );
  const step = (url: string): readonly string[] =>
    (next[url] ?? []).filter((to) => to.startsWith("file:") && !isCut(to));
  return [...reach(step, new Set([entry]), [entry])].sort(byText);
}

/** Breadth-first over `step` from `frontier`, never revisiting `seen`. */
function reach(
  step: (url: string) => readonly string[],
  seen: ReadonlySet<string>,
  frontier: readonly string[],
): ReadonlySet<string> {
  const fresh = R.unique(frontier.flatMap(step)).filter((u) => !seen.has(u));
  return fresh.length === 0
    ? seen
    : reach(step, new Set([...seen, ...fresh]), fresh);
}

/** Code-point order, the same on every machine and locale. */
export function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Hook keys of a `defineEval` argument: they re-run on a replay, so they are not inputs. */
const HOOK_KEYS = new Set(["assert", "skipIf"]);

/**
 * The eval file's text with the `assert` and `skipIf` properties of its
 * `defineEval({ … })` argument cut out. Those re-run against the replayed
 * report, so editing a threshold must not stale the lock; any other edit, a
 * comment included, does. Read with TypeScript's parser, never a pattern.
 */
export function withoutHooks(fileName: string, text: string): string {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const spans = [...hookSpans(sf, sf)].sort((a, b) => b.start - a.start);
  return spans.reduce(
    (out, s) => out.slice(0, s.start) + out.slice(s.end),
    text,
  );
}

interface Span {
  readonly start: number;
  readonly end: number;
}

function hookSpans(
  node: Readonly<TS.Node>,
  sf: Readonly<TS.SourceFile>,
): readonly Span[] {
  const own = isDefineEvalCall(node) ? argumentHooks(node, sf) : [];
  return [...own, ...node.getChildren(sf).flatMap((c) => hookSpans(c, sf))];
}

function isDefineEvalCall(node: Readonly<TS.Node>): node is TS.CallExpression {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  return ts.isIdentifier(name) && name.text === "defineEval";
}

function argumentHooks(
  call: Readonly<TS.CallExpression>,
  sf: Readonly<TS.SourceFile>,
): readonly Span[] {
  const arg = call.arguments.at(0);
  if (arg === undefined || !ts.isObjectLiteralExpression(arg)) return [];
  return arg.properties
    .filter((p) => HOOK_KEYS.has(propertyName(p)))
    .map((p) => ({ start: p.getStart(sf), end: p.getEnd() }));
}

function propertyName(p: Readonly<TS.ObjectLiteralElementLike>): string {
  const name = p.name;
  return name !== undefined &&
    (ts.isIdentifier(name) || ts.isStringLiteral(name))
    ? name.text
    : "";
}

/** What decides whether a recorded read is the eval's own input. */
export interface ReadFilter {
  readonly root: string;
  /** Every module file of the run's graph: the loader's own reads of them are not inputs. */
  readonly moduleFiles: ReadonlySet<string>;
  /** The eval's code closure, as `file:` URLs: a read counts only when one is on its stack. */
  readonly ownCode: ReadonlySet<string>;
}

/**
 * The recorded reads that are the eval's inputs: inside the project, outside
 * any `node_modules` (a package's files are in the code closure by identity
 * and bytes), not a module source, not testbud's own `.testbud/`, and read
 * with the eval's own code on the stack (testbud's reads are not).
 */
export function ownReads(
  reads: ReadonlyMap<string, ReadonlySet<string>>,
  f: ReadFilter,
): readonly string[] {
  return [...reads]
    .filter(([path, stack]) => isOwnRead(path, stack, f))
    .map(([path]) => path)
    .sort(byText);
}

function isOwnRead(
  path: string,
  stack: ReadonlySet<string>,
  f: ReadFilter,
): boolean {
  const rel = relative(f.root, path);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return false;
  const parts = rel.split(sep);
  if (parts.includes("node_modules") || parts[0] === ".testbud") return false;
  return !f.moduleFiles.has(path) && [...stack].some((u) => f.ownCode.has(u));
}

/**
 * The env variables the eval's own project code read without declaring them:
 * read with one of `projectCode` on the stack. A package reading `DEBUG` on
 * its own is not the eval's choice, so it is not named.
 */
export function unlockedEnv(
  env: ReadonlyMap<string, ReadonlySet<string>>,
  projectCode: ReadonlySet<string>,
  declared: readonly string[],
): readonly string[] {
  return [...env]
    .filter(
      ([name, stack]) =>
        !declared.includes(name) && [...stack].some((u) => projectCode.has(u)),
    )
    .map(([name]) => name)
    .sort(byText);
}

/** One tracked input as it is now: its hash, or why it has none. */
export type Current =
  | { readonly kind: "hash"; readonly hash: string }
  | { readonly kind: "missing" };

/** What a `--check` sees now for the keys a lock recorded. */
export interface CurrentInputs {
  readonly code: (key: string) => Current;
  readonly read: (key: string) => Current;
  readonly env: (name: string) => string;
  /** The env names the spec declares now. */
  readonly declaredEnv: readonly string[];
}

/**
 * Every tracked input that moved since the lock was recorded, one line each
 * naming it; empty when none did. Pure over what `now` answers.
 */
export function driftOf(
  recorded: TrackedInputs,
  now: CurrentInputs,
): readonly string[] {
  return [
    ...moved("code", recorded.code, now.code),
    ...moved("read", recorded.reads, now.read),
    ...envDrift(recorded.env, now),
  ];
}

function moved(
  what: string,
  recorded: Readonly<Record<string, string>>,
  now: (key: string) => Current,
): readonly string[] {
  return Object.entries(recorded).flatMap(([key, hash]) => {
    const cur = now(key);
    if (cur.kind === "missing") return [`${what} ${key}: no longer found`];
    return cur.hash === hash ? [] : [`${what} ${key}: changed`];
  });
}

function envDrift(
  recorded: Readonly<Record<string, string>>,
  now: CurrentInputs,
): readonly string[] {
  const names = new Set([...Object.keys(recorded), ...now.declaredEnv]);
  return [...names].sort(byText).flatMap((name) => {
    if (!(name in recorded)) return [`env ${name}: newly declared`];
    if (!now.declaredEnv.includes(name))
      return [`env ${name}: no longer declared`];
    return now.env(name) === recorded[name] ? [] : [`env ${name}: changed`];
  });
}

/** The text an env value is hashed as: unset and empty differ. */
export function envText(value: string | undefined): string {
  return value === undefined ? "\u0000unset" : `=${value}`;
}

/** What one eval child recorded (`src/eval-code-recorder.mts` fills it). */
export interface RecordedRun {
  /** Whether the resolve hook could be registered (`module.registerHooks` exists). */
  readonly hooks: boolean;
  /** Every resolved edge, `[parentURL, url]`; `parentURL` is `""` for an entry point. */
  readonly edges: [string, string][];
  /** Absolute path read → the `file:` URLs on the stack when it was read. */
  readonly reads: Map<string, Set<string>>;
  /** Env variable name read → the `file:` URLs on the stack when it was read. */
  readonly env: Map<string, Set<string>>;
}

/**
 * The lock's view of the machine for ONE eval file, injected by the program
 * that runs it (`src/eval-program.ts`). A run without it (an eval run in a
 * caller's own process) records no tracked inputs, and `--check` says so.
 */
export interface LockTracking {
  /** At `--update`, before the first run: why the inputs cannot be recorded, or undefined. */
  readonly refusal: () => string | undefined;
  /** At `--update`, after the run: the tracked inputs and one note per thing worth knowing. */
  readonly record: (declaredEnv: readonly string[]) => {
    readonly tracked: TrackedInputs;
    readonly notes: readonly string[];
  };
  /** At `--check`: one line per tracked input that moved (see {@link driftOf}). */
  readonly drift: (
    recorded: TrackedInputs,
    declaredEnv: readonly string[],
  ) => readonly string[];
}

const trackingScope = new AsyncLocalStorage<LockTracking>();

/** Run `fn` with `tracking` as the lock's view of the machine for every eval it runs. */
export function withLockTracking<T>(tracking: LockTracking, fn: () => T): T {
  return trackingScope.run(tracking, fn);
}

/** The lock tracking of the current run, or undefined outside `testbud eval`. */
export function currentLockTracking(): LockTracking | undefined {
  return trackingScope.getStore();
}
