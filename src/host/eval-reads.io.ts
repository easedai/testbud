/**
 * The files an eval's own code read, as a lock records them
 * (`src/host/eval-tracked.io.ts`): inside the root, a file git does not ignore
 * is hashed, and one that was absent is recorded as absent, so its appearing
 * later is a change; every other read is named in a note, never dropped
 * silently — a gitignored file (its contents stay out of a committed lock)
 * and a file outside the root (it has no key that holds on another machine).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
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
      by.present.map((p) => [key(p), sha256short(readFileSync(p))] as const),
    ),
    absent: by.absent.map(key).sort(byText),
    notes: readNotes(by, key, root),
  };
}

type ReadKind = "ignored" | "outside" | "present" | "absent";

/** Each read by what the lock does with it. */
function sorted(
  own: readonly string[],
  root: string,
): Readonly<Record<ReadKind, readonly string[]>> {
  const [inside, outside] = R.partition(own, (p) => isInside(p, root));
  const ignored = ignoredOf(root, inside);
  const [present, absent] = R.partition(
    inside.filter((p) => !ignored.has(p)),
    (p) => existsSync(p),
  );
  return { ignored: [...ignored], outside, present, absent };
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
