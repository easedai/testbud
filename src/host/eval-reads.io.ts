/**
 * The files an eval's own code read, as a lock records them
 * (`src/host/eval-tracked.io.ts`): inside the root, a file git does not ignore
 * is hashed, and one that was absent is recorded as absent, so its appearing
 * later is a change; every other read is named in a note, never dropped
 * silently — a gitignored file (its contents stay out of a committed lock)
 * and a file outside the root (it has no key that holds on another machine).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "remeda";

import { sha256short } from "../core/hash.js";
import {
  byText,
  isInside,
  ownReads,
  projectKey,
  type RecordedRun,
} from "../core/eval-tracked.js";

/** What a lock records of the eval's reads, and the notes about the rest. */
export interface Reads {
  readonly tracked: Readonly<Record<string, string>>;
  readonly absent: readonly string[];
  readonly notes: readonly string[];
}

/** The reads of `r` the eval's own code (`ownCode`, `file:` URLs) made, keyed from `root`. */
export function trackedReads(
  r: RecordedRun,
  root: string,
  ownCode: ReadonlySet<string>,
): Reads {
  const own = ownReads(r.reads, {
    root,
    moduleFiles: moduleFilesOf(r),
    ownCode,
  });
  const by = sorted(own, root);
  const key = (p: string): string => projectKey(p, root);
  return {
    tracked: Object.fromEntries(
      by.present.map((p) => [key(p), hashRead(p)] as const),
    ),
    absent: by.absent.map(key).sort(byText),
    notes: readNotes(by, key, root),
  };
}

/**
 * The hash a read is tracked by: a file's bytes; a directory (a `stat` or
 * `existsSync` of one) by its being a directory, since a listing is not tracked.
 */
export function hashRead(path: string): string {
  return statSync(path).isDirectory()
    ? sha256short("\u0000directory")
    : sha256short(readFileSync(path));
}

type ReadKind = "ignored" | "unanswered" | "outside" | "present" | "absent";

/** Each read by what the lock does with it. */
function sorted(
  own: readonly string[],
  root: string,
): Readonly<Record<ReadKind, readonly string[]>> {
  const [inside, outside] = R.partition(own, (p) => isInside(p, root));
  const { ignored, unanswered } = ignoredOf(root, inside);
  const [present, absent] = R.partition(
    inside.filter((p) => !ignored.has(p) && !unanswered.has(p)),
    (p) => existsSync(p),
  );
  return {
    ignored: [...ignored],
    unanswered: [...unanswered],
    outside,
    present,
    absent,
  };
}

/** One note per read: each kept one, and why each other one was not. */
function readNotes(
  by: Readonly<Record<ReadKind, readonly string[]>>,
  key: (path: string) => string,
  root: string,
): readonly string[] {
  return [
    ...by.ignored.map(
      (p) =>
        `read ${key(p)} but did not track it: git ignores it, so its contents stay out of a committed lock`,
    ),
    ...by.unanswered.map(
      (p) =>
        `read ${key(p)} but did not track it: git could not say whether it ignores it (a submodule, or a path it will not follow), so its contents stay out of a committed lock`,
    ),
    ...by.outside.map(
      (p) =>
        `read ${p} but did not track it: it is outside ${root}, the directory the lock's keys start from`,
    ),
    ...by.present.map((p) => `tracks ${key(p)}, a file the eval's code read`),
    ...by.absent.map(
      (p) => `tracks ${key(p)} as absent: the eval's code tried to read it`,
    ),
  ];
}

/** Every module file of the run's graph: the loader's own reads of them are not inputs. */
function moduleFilesOf(r: RecordedRun): ReadonlySet<string> {
  return new Set(
    r.edges
      .flatMap(([from, , to]) => [from, to])
      .filter((u) => u.startsWith("file:"))
      .map((u) => fileURLToPath(u)),
  );
}

/** What git said of a batch of paths. */
type CheckIgnore =
  | { readonly kind: "answered"; readonly ignored: ReadonlySet<string> }
  | { readonly kind: "failed" };

function checkIgnore(root: string, paths: readonly string[]): CheckIgnore {
  const r = spawnSync("git", ["check-ignore", "--stdin", "-z"], {
    cwd: root,
    input: paths.join("\0"),
    encoding: "utf8",
  });
  // 0: some are ignored, 1: none is. Anything else answers for none of them.
  if (r.status !== 0 && r.status !== 1) return { kind: "failed" };
  const ignored = r.stdout
    .split("\0")
    .filter(Boolean)
    .map((p) => resolve(root, p));
  return { kind: "answered", ignored: new Set(ignored) };
}

function inWorkTree(root: string): boolean {
  const r = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: root,
    encoding: "utf8",
  });
  return r.status === 0 && r.stdout.trim() === "true";
}

/** Where `path` really is: through every symlink, its last segment kept when it is absent. */
function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    try {
      return join(realpathSync(dirname(path)), basename(path));
    } catch {
      return path;
    }
  }
}

interface Ignored {
  readonly ignored: ReadonlySet<string>;
  /** Paths git could not answer for: kept out of the lock, fail closed. */
  readonly unanswered: ReadonlySet<string>;
}

/**
 * The paths of `paths` git ignores; outside a git repository, the dotfiles.
 * When git refuses the batch (exit 128 on a path beyond a symlink, or in a
 * submodule), each path is asked again where it really is, and one git still
 * cannot answer for is unanswered: never hashed into the lock.
 */
function ignoredOf(root: string, paths: readonly string[]): Ignored {
  const none = new Set<string>();
  if (paths.length === 0) return { ignored: none, unanswered: none };
  const batch = checkIgnore(root, paths);
  if (batch.kind === "answered")
    return { ignored: batch.ignored, unanswered: none };
  if (!inWorkTree(root))
    return {
      ignored: new Set(paths.filter((p) => basename(p).startsWith("."))),
      unanswered: none,
    };
  const each = paths.map((p) => [p, checkIgnore(root, [realOf(p)])] as const);
  const pick = (want: (c: CheckIgnore) => boolean): ReadonlySet<string> =>
    new Set(each.filter(([, c]) => want(c)).map(([p]) => p));
  return {
    ignored: pick((c) => c.kind === "answered" && c.ignored.size > 0),
    unanswered: pick((c) => c.kind === "failed"),
  };
}
