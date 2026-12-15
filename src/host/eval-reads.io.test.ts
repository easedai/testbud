/**
 * Which reads of the eval's own code a lock keeps: a file inside the root is
 * hashed, an absent one is kept as absent, and every other read is named in
 * a note — one git ignores, a dotfile outside git, one outside the root.
 */
import { it } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { trackedReads } from "./eval-reads.io.js";
import type { RecordedRun } from "../core/eval-tracked.js";

const temp = (): string =>
  realpathSync(mkdtempSync(join(tmpdir(), "testbud-reads-")));

/** A run whose eval file read each of `paths`. */
function runReading(own: string, paths: readonly string[]): RecordedRun {
  return {
    hooks: true,
    edges: [["", own, own, "import"]],
    reads: new Map(paths.map((p) => [p, new Set([own])] as const)),
    env: new Map(),
    envEnumerated: new Set(),
  };
}

function readsIn(root: string, paths: readonly string[]) {
  const own = pathToFileURL(join(root, "x.eval.mjs")).href;
  return trackedReads(runReading(own, paths), root, new Set([own]));
}

it("hashes a present read, keeps an absent one, and names each one it drops", () => {
  const ws = temp();
  try {
    const root = join(ws, "repo");
    mkdirSync(root);
    spawnSync("git", ["init", "-q"], { cwd: root });
    writeFileSync(join(root, ".gitignore"), "secret.json\n");
    writeFileSync(join(root, "data.json"), "{}\n");
    writeFileSync(join(root, "secret.json"), "{}\n");
    writeFileSync(join(ws, "elsewhere.json"), "{}\n");
    const r = readsIn(root, [
      join(root, "data.json"),
      join(root, "secret.json"),
      join(root, "override.json"),
      join(ws, "elsewhere.json"),
    ]);
    assert.deepEqual(Object.keys(r.tracked), ["data.json"]);
    assert.deepEqual(r.absent, ["override.json"]);
    // Guards: a gitignored file never reaches a committed lock, and is still named.
    assert.ok(
      r.notes.some(
        (n) => n.includes("secret.json") && n.includes("git ignores"),
      ),
    );
    // Guards: a read outside the root is never dropped silently.
    assert.ok(
      r.notes.some(
        (n) => n.includes("elsewhere.json") && n.includes("outside"),
      ),
    );
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

it("outside a git work tree, a dotfile read is treated as ignored", () => {
  const root = temp();
  try {
    writeFileSync(join(root, "data.json"), "{}\n");
    writeFileSync(join(root, ".env"), "SECRET=1\n");
    const r = readsIn(root, [join(root, "data.json"), join(root, ".env")]);
    assert.deepEqual(Object.keys(r.tracked), ["data.json"]);
    assert.ok(r.notes.some((n) => n.includes(".env")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
