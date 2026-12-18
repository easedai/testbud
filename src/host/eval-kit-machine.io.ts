/**
 * The disk side of a six-concept eval run's tree (`KitRunMachine`,
 * `src/eval-kit-tree.ts`): a throwaway directory per run, its files, the
 * project copy, and `run.sh` on the host when the eval allowed it.
 */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { makeTmpDir, removeTrees } from "../core/tmp-root.js";
import type { KitRunMachine, MachineFile } from "../core/eval-kit/machine.js";
import type { SpawnOutcome } from "../core/eval-kit/run.js";
import { snapshotProject } from "./snapshot.io.js";
import { hookDiskOf } from "../core/file-view.js";
import { diskView } from "./disk-view.io.js";

/** What a spawn ended with, as the run's `sh` reads it. */
function outcomeOf(r: Readonly<SpawnSyncReturns<string>>): SpawnOutcome {
  const base = { status: r.status, signal: r.signal, stdout: r.stdout };
  if (r.error === undefined) return base;
  const code = "code" in r.error ? r.error.code : undefined;
  return {
    ...base,
    error: {
      message: r.error.message,
      ...(typeof code === "string" ? { code } : {}),
    },
  };
}

/** No file at the path, as opposed to one that is there and cannot be read. */
const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

/** A read's error as a file: absent when nothing is there, else unreadable. */
function failedRead(e: unknown): MachineFile {
  const code: unknown = e instanceof Error ? Reflect.get(e, "code") : null;
  if (typeof code === "string" && NOT_THERE.has(code))
    return { state: "absent" };
  return {
    state: "unreadable",
    why: e instanceof Error ? e.message : String(e),
  };
}

/** `path` as read: its text, absent, or unreadable with the error's message. */
function readFile(path: string): MachineFile {
  try {
    return { state: "present", text: readFileSync(path, "utf8") };
  } catch (e) {
    return failedRead(e);
  }
}

/** The machine itself. */
export const evalKitMachine: KitRunMachine = {
  tree: () => makeTmpDir("kit-run"),
  makeDir: (dir) => {
    mkdirSync(dir, { recursive: true });
  },
  writeFile: (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  },
  readFile,
  hookReads: (dir) => hookDiskOf(diskView(dir)),
  remove: (paths) => {
    removeTrees(paths); // never throws (#626)
  },
  hostSh: (command, at) =>
    outcomeOf(
      spawnSync("sh", ["-c", command], {
        cwd: at.cwd,
        encoding: "utf8",
        timeout: at.timeoutMs,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    ),
  copyProject: snapshotProject,
};
