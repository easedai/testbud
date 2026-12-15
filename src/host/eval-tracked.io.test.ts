/**
 * The machine side of the lock's tracked inputs, over a real temp project and
 * a hand-made recorded run (the recorder itself runs in
 * src/eval-lock-tracking.test.ts): refusals, what is recorded, what git keeps
 * out of a committed lock, and what `--check` finds moved or missing.
 */
import { afterEach, describe, it } from "vitest";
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

import { lockTrackingFor } from "./eval-tracked.io.js";
import { RECORDER_SLOT } from "../core/eval-recorder-slot.js";
import type { RecordedRun } from "../core/eval-tracked.js";

const setRecorded = (run: RecordedRun): void => {
  Reflect.set(globalThis, RECORDER_SLOT, run);
};
afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_SLOT);
});

const url = (path: string): string => pathToFileURL(path).href;

/** A project: an eval file, a module it imports, a package, data and a dotfile. */
function project(git: boolean): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "testbud-tracked-")));
  if (git) {
    writeFileSync(join(dir, "package.json"), "{}");
    spawnSync("git", ["init", "-q"], { cwd: dir });
    writeFileSync(join(dir, ".gitignore"), ".env\n");
  }
  mkdirSync(join(dir, "lib"));
  writeFileSync(join(dir, "lib", "a.mjs"), "export const a = 1;\n");
  mkdirSync(join(dir, "node_modules", "dep"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "dep", "package.json"), "{}");
  writeFileSync(join(dir, "node_modules", "dep", "i.js"), "1\n");
  writeFileSync(join(dir, "data.json"), "{}\n");
  writeFileSync(join(dir, ".env"), "SECRET=1\n");
  writeFileSync(
    join(dir, "x.eval.mjs"),
    `defineEval({ a: 1, assert: () => 1 });\n`,
  );
  return dir;
}

function recordedRun(dir: string): RecordedRun {
  const own = url(join(dir, "x.eval.mjs"));
  return {
    hooks: true,
    edges: [
      ["", own],
      [own, url(join(dir, "lib", "a.mjs"))],
      [own, url(join(dir, "node_modules", "dep", "i.js"))],
    ],
    reads: new Map([
      [join(dir, "data.json"), new Set([own])],
      [join(dir, ".env"), new Set([own])],
      [join(dir, "gone.json"), new Set([own])],
    ]),
    env: new Map([["OTHER", new Set([own])]]),
  };
}

describe("refusal", () => {
  it("with no recorder loaded, says how to run it", () => {
    const dir = project(false);
    try {
      assert.match(
        lockTrackingFor(join(dir, "x.eval.mjs")).refusal() ?? "",
        /testbud eval --update/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("on a Node without registerHooks, names the version that has it", () => {
    const dir = project(false);
    try {
      setRecorded({ ...recordedRun(dir), hooks: false });
      const t = lockTrackingFor(join(dir, "x.eval.mjs"));
      assert.match(t.refusal() ?? "", /22\.15/);
      setRecorded(recordedRun(dir));
      assert.equal(t.refusal(), undefined);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("records the closure, the reads git does not ignore, and the declared env", () => {
  const dir = project(true);
  try {
    setRecorded(recordedRun(dir));
    const t = lockTrackingFor(join(dir, "x.eval.mjs"));
    const { tracked, notes } = t.record(["THRESHOLD"]);
    assert.deepEqual(Object.keys(tracked.code), [
      "lib/a.mjs",
      "pkg:dep@unknown/i.js",
      "x.eval.mjs",
    ]);
    // Guards: a gitignored file (`.env`) never reaches a committed lock.
    assert.deepEqual(Object.keys(tracked.reads), ["data.json"]);
    assert.ok(notes.some((n) => n.includes(".env")));
    assert.deepEqual(Object.keys(tracked.env), ["THRESHOLD"]);
    assert.deepEqual(tracked.envUnlocked, ["OTHER"]);
    assert.deepEqual(t.drift(tracked, ["THRESHOLD"]), []);

    writeFileSync(
      join(dir, "x.eval.mjs"),
      `defineEval({ a: 1, assert: () => 2 });\n`,
    );
    assert.deepEqual(
      t.drift(tracked, ["THRESHOLD"]),
      [],
      "an assert edit is not drift",
    );

    writeFileSync(join(dir, "lib", "a.mjs"), "export const a = 2;\n");
    rmSync(join(dir, "data.json"));
    rmSync(join(dir, "node_modules"), { recursive: true });
    const lines = t.drift(tracked, ["THRESHOLD"]);
    for (const key of ["lib/a.mjs", "data.json", "pkg:dep@unknown/i.js"])
      assert.ok(
        lines.some((l) => l.includes(key)),
        key,
      );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("outside a git work tree, a dotfile read is treated as ignored", () => {
  const dir = project(false);
  try {
    setRecorded(recordedRun(dir));
    const { tracked } = lockTrackingFor(join(dir, "x.eval.mjs")).record([]);
    assert.deepEqual(Object.keys(tracked.reads), ["data.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("with no recorded run, records only the eval file itself", () => {
  const dir = project(false);
  try {
    const { tracked } = lockTrackingFor(join(dir, "x.eval.mjs")).record([]);
    assert.deepEqual(Object.keys(tracked.code), ["x.eval.mjs"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
