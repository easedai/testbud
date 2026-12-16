/**
 * The selection matrix through the eval lock (`./eval-selection-lock.ts`,
 * testbud#1239): `--update` records a lock, `--check` replays it without
 * measuring, and a spec or plugin change goes stale — never a harness run.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { measureSelectionMatrixLocked } from "./eval-selection-lock.js";
import { readLock, writeLock, buildLock } from "./eval-lock.js";
import { diskView } from "./host/disk-view.io.js";
import type { SelectionMatrixSpec } from "./eval-define.js";
import type { SelectionReport } from "./scan-behavioral.js";

const MODEL = "claude-sonnet-4-6-20260101";
const NAME = "evals/sel.eval.mjs";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tb-sel-lock-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A plugin with two model-invocable skills. */
function twoSkillPlugin(description = "does a"): string {
  const root = join(dir, "plugin");
  for (const [name, desc] of [
    ["a", description],
    ["b", "does b"],
  ]) {
    mkdirSync(join(root, "skills", name), { recursive: true });
    writeFileSync(
      join(root, "skills", name, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${desc}\n---\nbody\n`,
    );
  }
  return root;
}

const REPORT: SelectionReport = {
  available: true,
  skills: ["a", "b"],
  matrix: [
    [1, 0],
    [0, 1],
  ],
  perSkill: [],
  collisionRate: 0,
  n: 2,
};

/** A measurement that counts its calls instead of starting a harness. */
function counting(report: SelectionReport = REPORT) {
  const calls: string[] = [];
  return {
    calls,
    measure: (view: { readonly root: string }) => {
      calls.push(view.root);
      return Promise.resolve(report);
    },
  };
}

const spec = (pluginDir: string): SelectionMatrixSpec => ({
  pluginDir,
  model: MODEL,
  prompts: { a: { prompts: ["do a"] }, b: { prompts: ["do b"] } },
});

async function run(
  s: SelectionMatrixSpec,
  mode: "check" | "update",
  m = counting(),
  lockName: string | undefined = NAME,
): Promise<SelectionReport> {
  return measureSelectionMatrixLocked(s, {
    lockName,
    viewOf: diskView,
    measure: m.measure,
    lock: { mode, dir: join(dir, "locks") },
  });
}

test("--update records a lock, --check replays it without measuring", async () => {
  const s = spec(twoSkillPlugin());
  const rec = counting();
  await run(s, "update", rec);
  expect(rec.calls).toHaveLength(1);
  // Guards: the matrix now has a lock, keyed by the eval file, with a spec hash.
  expect(readLock(join(dir, "locks"), NAME)?.specHash).toBeDefined();

  const chk = counting();
  const replayed = await run(s, "check", chk);
  // Guards: #1239 — `--check` never reaches the harness run path.
  expect(chk.calls).toEqual([]);
  expect(replayed).toEqual(REPORT);
});

test("--check with no lock for this eval refuses without measuring", async () => {
  const s = spec(twoSkillPlugin());
  // Another eval's lock is committed, so the CLI pre-gate lets the file through.
  writeLock(
    join(dir, "locks"),
    buildLock({
      name: "other",
      inputsHash: "0000000000000000",
      specHash: "0000000000000000",
      model: MODEL,
      harnessVersionKey: "x",
      evalApiVersion: 1,
      builtAt: "t",
      report: {},
    }),
  );
  const chk = counting();
  await expect(run(s, "check", chk)).rejects.toThrow();
  expect(chk.calls).toEqual([]);
});

test("--check of an eval with no file to key it refuses without measuring", async () => {
  const chk = counting();
  await expect(
    run(spec(twoSkillPlugin()), "check", chk, undefined),
  ).rejects.toThrow();
  expect(chk.calls).toEqual([]);
});

test.each<[string, (s: SelectionMatrixSpec) => SelectionMatrixSpec]>([
  [
    "a prompt",
    (s) => ({ ...s, prompts: { ...s.prompts, a: { prompts: ["do A"] } } }),
  ],
  ["the model", (s) => ({ ...s, model: "claude-opus-4-1-20260101" })],
  ["the effort", (s) => ({ ...s, effort: "low" })],
])("a change to %s goes stale without measuring", async (_what, edit) => {
  const s = spec(twoSkillPlugin());
  await run(s, "update");
  const chk = counting();
  await expect(run(edit(s), "check", chk)).rejects.toThrow();
  expect(chk.calls).toEqual([]);
});

test("a skill description edit goes stale", async () => {
  const s = spec(twoSkillPlugin());
  await run(s, "update");
  twoSkillPlugin("does a, differently");
  const chk = counting();
  await expect(run(s, "check", chk)).rejects.toThrow();
  expect(chk.calls).toEqual([]);
});

test("a knob (trials, concurrency) replays", async () => {
  const s = spec(twoSkillPlugin());
  await run(s, "update");
  const chk = counting();
  await run({ ...s, trials: 9, concurrency: 4 }, "check", chk);
  expect(chk.calls).toEqual([]);
});

test("an unavailable matrix is not recorded", async () => {
  const s = spec(twoSkillPlugin());
  await run(
    s,
    "update",
    counting({ ...REPORT, available: false, note: "no harness" }),
  );
  // Guards: a lock claims a measurement; "could not run" is not one.
  expect(readLock(join(dir, "locks"), NAME)).toBeNull();
});
