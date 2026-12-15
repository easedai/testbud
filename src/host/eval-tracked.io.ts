/**
 * The machine side of the eval lock's tracked inputs (`src/core/eval-tracked.ts`):
 * where the project root is, what the preloaded recorder saw, the bytes of each
 * file, the version of each package, which reads git ignores, and the value of
 * each declared env variable. Built once per eval file by `src/eval-program.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { sha256short } from "../core/hash.js";
import { RECORDER_SLOT } from "../core/eval-recorder-slot.js";
import { codeFiles, projectRoot, versionOf } from "./eval-code-files.io.js";
import {
  byText,
  closureOf,
  driftOf,
  envText,
  ownReads,
  packageAt,
  packageKey,
  projectKey,
  unlockedEnv,
  withoutHooks,
  type Current,
  type CurrentInputs,
  type LockTracking,
  type RecordedRun,
  type TrackedInputs,
} from "../core/eval-tracked.js";

/** testbud's own built files: the walk over the eval's code stops at them. */
const SELF_DIST = pathToFileURL(resolve(import.meta.dirname, "..")).href + "/";

/** A run with nothing recorded: the recorder was not loaded. */
const EMPTY_RUN: RecordedRun = {
  hooks: false,
  edges: [],
  reads: new Map(),
  env: new Map(),
};

function isRecordedRun(v: unknown): v is RecordedRun {
  return typeof v === "object" && v !== null && "edges" in v && "reads" in v;
}

function recorded(): RecordedRun | undefined {
  const slot: unknown = Reflect.get(globalThis, RECORDER_SLOT);
  return isRecordedRun(slot) ? slot : undefined;
}

/** The lock key of an absolute file path. */
function keyOf(path: string, root: string): string {
  const pkg = packageAt(path);
  return pkg === undefined
    ? projectKey(path, root)
    : packageKey(pkg, versionOf(pkg.dir));
}

/** The paths of `paths` git ignores; outside a git repository, the dotfiles. */
function ignoredOf(
  root: string,
  paths: readonly string[],
): ReadonlySet<string> {
  if (paths.length === 0) return new Set();
  const r = spawnSync("git", ["check-ignore", "--stdin", "-z"], {
    cwd: root,
    input: paths.join("\0"),
    encoding: "utf8",
  });
  // 0: some are ignored, 1: none is. Anything else: not a work tree, or no git.
  if (r.status === 0 || r.status === 1)
    return new Set(
      r.stdout
        .split("\0")
        .filter(Boolean)
        .map((p) => resolve(root, p)),
    );
  return new Set(paths.filter((p) => basename(p).startsWith(".")));
}

/** The lock tracking of one eval file. */
export function lockTrackingFor(evalFile: string): LockTracking {
  const entry = realpathSync(resolve(evalFile));
  const root = projectRoot(dirname(entry));
  const hashFile = (path: string): string =>
    path === entry
      ? sha256short(withoutHooks(entry, readFileSync(path, "utf8")))
      : sha256short(readFileSync(path));
  return {
    refusal: () => refusalOf(recorded()),
    record: (declaredEnv) =>
      recordRun(recorded() ?? EMPTY_RUN, {
        entry,
        root,
        hashFile,
        declaredEnv,
      }),
    drift: (tracked, declaredEnv) =>
      driftOf(tracked, currentInputs(tracked, { root, hashFile, declaredEnv })),
  };
}

function refusalOf(run: RecordedRun | undefined): string | undefined {
  if (run === undefined)
    return (
      "the code recorder is not loaded in this process, so the lock cannot name " +
      "the code this eval runs. Run it with `testbud eval --update`."
    );
  return run.hooks
    ? undefined
    : `recording the code an eval imports needs Node 22.15 or newer ` +
        `(module.registerHooks); this is Node ${process.versions.node}. ` +
        `Upgrade Node and run \`testbud eval --update\` again.`;
}

interface RecordAt {
  readonly entry: string;
  readonly root: string;
  readonly hashFile: (path: string) => string;
  readonly declaredEnv: readonly string[];
}

function recordRun(
  r: RecordedRun,
  at: RecordAt,
): ReturnType<LockTracking["record"]> {
  const closure = closureOf(r.edges, pathToFileURL(at.entry).href, (u) =>
    u.startsWith(SELF_DIST),
  );
  const reads = trackedReads(r, at.root, new Set(closure));
  const projectCode = new Set(
    closure.filter((u) => packageAt(fileURLToPath(u)) === undefined),
  );
  const envUnlocked = unlockedEnv(r.env, projectCode, at.declaredEnv);
  const tracked: TrackedInputs = {
    code: codeHashes(closure, at),
    reads: reads.tracked,
    env: envHashes(at.declaredEnv),
    envUnlocked,
  };
  return { tracked, notes: [...reads.notes, ...envNotes(envUnlocked)] };
}

function codeHashes(
  closure: readonly string[],
  at: RecordAt,
): Readonly<Record<string, string>> {
  return sortedRecord(
    closure.map((u) => {
      const p = fileURLToPath(u);
      return [keyOf(p, at.root), at.hashFile(p)] as const;
    }),
  );
}

/** Every module file of the run's graph: the loader's own reads of them are not inputs. */
function moduleFilesOf(r: RecordedRun): ReadonlySet<string> {
  return new Set(
    r.edges
      .flat()
      .filter((u) => u.startsWith("file:"))
      .map((u) => fileURLToPath(u)),
  );
}

interface Reads {
  readonly tracked: Readonly<Record<string, string>>;
  readonly notes: readonly string[];
}

function trackedReads(
  r: RecordedRun,
  root: string,
  ownCode: ReadonlySet<string>,
): Reads {
  const own = ownReads(r.reads, {
    root,
    moduleFiles: moduleFilesOf(r),
    ownCode,
  });
  const ignored = ignoredOf(root, own);
  const kept = own.filter((p) => !ignored.has(p) && existsSync(p));
  const key = (p: string): string => projectKey(p, root);
  return {
    tracked: sortedRecord(
      kept.map((p) => [key(p), sha256short(readFileSync(p))] as const),
    ),
    notes: [
      ...[...ignored].map((p) => ignoredNote(key(p))),
      ...kept.map((p) => `tracks ${key(p)}, a file the eval's code read`),
    ],
  };
}

function ignoredNote(key: string): string {
  return `read ${key} but did not track it: git ignores it, so its contents stay out of a committed lock`;
}

function envNotes(names: readonly string[]): readonly string[] {
  return names.map(
    (n) =>
      `the eval's code reads ${n} outside lock.env: a change to it replays the old result (declare it in lock.env to lock it)`,
  );
}

function envHashes(names: readonly string[]): Readonly<Record<string, string>> {
  return sortedRecord(
    names.map((n) => [n, sha256short(envText(process.env[n]))] as const),
  );
}

/** A record with its keys in code-point order, so the lock diffs the same everywhere. */
function sortedRecord(
  entries: readonly (readonly [string, string])[],
): Readonly<Record<string, string>> {
  return Object.fromEntries([...entries].sort(([a], [b]) => byText(a, b)));
}

interface CheckAt {
  readonly root: string;
  readonly hashFile: (path: string) => string;
  readonly declaredEnv: readonly string[];
}

function currentInputs(tracked: TrackedInputs, at: CheckAt): CurrentInputs {
  const files = codeFiles(Object.keys(tracked.code), at.root);
  const hashOf = (path: string | undefined): Current =>
    path !== undefined && existsSync(path)
      ? { kind: "hash", hash: at.hashFile(path) }
      : { kind: "missing" };
  return {
    code: (key) => hashOf(files.get(key)),
    read: (key) => hashOf(resolve(at.root, key)),
    env: (name) => sha256short(envText(process.env[name])),
    declaredEnv: at.declaredEnv,
  };
}
