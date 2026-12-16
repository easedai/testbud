/**
 * The exit codes `src/eval-run.ts` answers with, and what its preflight
 * refuses before `skipIf`, and that `--check` starts no harness run for any
 * measurement (testbud#1239). The run itself is exercised through child
 * processes in `entries/eval.test.ts` and `eval-entry.test.ts`.
 */
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { EXIT, exitCodeFor } from "./core/exit-code.js";

import {
  UNANSWERED_STUB_EXIT_CODE,
  UNANSWERED_STUB_VERB_EXIT,
} from "./eval-entry.js";
import { EVAL_DEFINITION } from "./eval-define.js";
import { diskView } from "./host/disk-view.io.js";
import {
  exitCodeOf,
  publicExitCodeOf,
  runDefinition,
  type EvalOutcome,
} from "./eval-run.js";
import { measureSelectionMatrixLocked } from "./eval-selection-lock.js";
import { DEFAULT_LOCK_DIR } from "./eval-lock.js";

const failedWith = (code: number): EvalOutcome => ({
  kind: "failed",
  code,
  message: "m",
  report: undefined,
});

test("publicExitCodeOf gives the code `testbud eval` exits with, not the child's sentinel", () => {
  // Guards: Codex finding on #587 — `paid_runEval` exited 78 on an unanswered
  // stub where `testbud eval` exits 2 for the same eval.
  assert.equal(
    exitCodeOf(failedWith(UNANSWERED_STUB_EXIT_CODE)),
    UNANSWERED_STUB_EXIT_CODE,
  );
  assert.equal(
    publicExitCodeOf(failedWith(UNANSWERED_STUB_EXIT_CODE)),
    UNANSWERED_STUB_VERB_EXIT,
  );
  // Guards: `testbud eval` stops with EXIT.cannotRun and prints this constant as its code.
  assert.equal(UNANSWERED_STUB_VERB_EXIT, exitCodeFor(EXIT.cannotRun));
  // The quiet half: every other code passes through unchanged.
  assert.equal(publicExitCodeOf(failedWith(1)), 1);
  assert.equal(publicExitCodeOf({ kind: "refused", message: "m" }), 1);
  assert.equal(publicExitCodeOf({ kind: "skipped", reason: "r" }), 77);
});

test("a malformed case list is refused before skipIf runs", async () => {
  const skips: string[] = [];
  const definition = {
    [EVAL_DEFINITION]: true,
    runEval: {
      env: { kind: "local", inherit: "all", reason: "unit test" },
      experimental_regressionCases: [{ id: "no-repo" }],
    },
    skipIf: () => {
      skips.push("asked");
      return "no agent binary here";
    },
  };
  const outcome = await runDefinition(definition, {
    label: "cases.eval.mjs",
    trials: undefined,
    host: undefined,
    viewOf: diskView,
  });
  // Guards: a file that skips on this machine still shows its broken case list.
  assert.equal(outcome.kind, "refused");
  assert.deepEqual(skips, []);
});

test("a description with no `assert` ends `measured`, not `passed`, exit 0", async () => {
  const fired = {
    turns: { state: "reported", value: 1 },
    output: "",
    replies: { observable: true, items: [] },
    toolCalls: [],
    hooks: { observable: true, declared: [], fired: [] },
    subagents: [],
    usage: {
      costUsd: { state: "unreported", harness: "fake", why: "a fake run" },
      tokens: { state: "unreported", harness: "fake", why: "a fake run" },
      cacheTokens: { state: "unreported", harness: "fake", why: "a fake run" },
    },
  } as const;
  const definition = (assert?: () => void) => ({
    [EVAL_DEFINITION]: true,
    measureTriggerRate: {
      pluginDir: "/p",
      stubSkillBodies: false,
      prompts: ["x one"],
      minPrompts: 1,
      minDistance: 0,
      fired: () => false,
      trials: 1,
      spacingSec: 0,
      sandbox: { dangerouslyUnsandboxed: "unit test: a fake runner" },
    },
    evalDriver: {
      runner: () => Promise.resolve({ code: 0, stdout: "" }),
      parse: () => fired,
    },
    ...(assert === undefined ? {} : { assert }),
  });
  const run = (def: object) =>
    runDefinition(def, {
      label: "t.eval.mjs",
      trials: undefined,
      host: undefined,
      viewOf: diskView,
    });
  // Guards: #422 — an eval that cannot fail is not reported as one that passed.
  const ungated = await run(definition());
  assert.equal(ungated.kind, "measured");
  assert.equal(exitCodeOf(ungated), 0);
  // The quiet half: with an `assert` that holds, it passed.
  assert.equal((await run(definition(() => undefined))).kind, "passed");
});

test("a six-concept description is refused loudly, and none of its pieces runs", async () => {
  const called: string[] = [];
  const piece = (name: string) => () => {
    called.push(name);
    throw new Error(`${name} ran`);
  };
  const definition = {
    [EVAL_DEFINITION]: true,
    cases: piece("cases"),
    trials: 1,
    task: piece("task"),
    score: piece("score"),
    report: piece("report"),
    skipIf: piece("skipIf"),
  };
  const outcome = await runDefinition(definition, {
    label: "kit.eval.mjs",
    trials: undefined,
    host: undefined,
    viewOf: diskView,
  });
  // Guards: until the live run is wired, the new form never reads as "declares nothing" or as passed.
  assert.equal(outcome.kind, "refused");
  assert.deepEqual(called, []);
});

// --- `--check` never starts the harness (testbud#1239) ------------------------

const MODEL = "claude-sonnet-4-6-20260101";

/**
 * A scratch repo with a two-skill plugin, and a fake `claude` first on PATH
 * that leaves a marker when anything starts it. Runs `body` with the lock
 * mode set and the repo as the working folder, then puts both back.
 */
async function inScratchRepo(
  mode: "check" | "update",
  body: (repo: {
    dir: string;
    started: () => boolean;
    forget: () => void;
  }) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "tb-eval-run-"));
  const bin = join(dir, "bin");
  const marker = join(dir, "started");
  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), `#!/bin/sh\ntouch "${marker}"\nexit 0\n`);
  chmodSync(join(bin, "claude"), 0o755);
  for (const name of ["a", "b"]) {
    mkdirSync(join(dir, "plugin", "skills", name), { recursive: true });
    writeFileSync(
      join(dir, "plugin", "skills", name, "SKILL.md"),
      `---\nname: ${name}\ndescription: does ${name}\n---\nbody\n`,
    );
  }
  const saved = { cwd: process.cwd(), env: { ...process.env } };
  process.chdir(dir);
  process.env["PATH"] = `${bin}${delimiter}${saved.env["PATH"] ?? ""}`;
  process.env["TESTBUD_EVAL_LOCK"] = mode;
  try {
    await body({
      dir,
      started: () => existsSync(marker),
      forget: () => {
        rmSync(marker, { force: true });
      },
    });
  } finally {
    process.chdir(saved.cwd);
    process.env = saved.env;
    rmSync(dir, { recursive: true, force: true });
  }
}

const SELECTION = {
  pluginDir: "plugin",
  model: MODEL,
  prompts: { a: { prompts: ["do a"] }, b: { prompts: ["do b"] } },
};

const DECLARED = {
  runEval: {
    name: "outcome",
    env: { kind: "local", inherit: "all", reason: "unit test" },
    task: "do it",
    model: MODEL,
    measure: () => ({ ok: 1 }),
  },
  measureTriggerRate: {
    name: "trigger",
    pluginDir: "plugin",
    prompts: ["do a", "please do a"],
    fired: () => true,
    minPrompts: 1,
    minDistance: 0,
    model: MODEL,
    sandbox: { dangerouslyUnsandboxed: "unit test: no run may start" },
  },
  measureSelectionMatrix: SELECTION,
} as const;

const runIn = (kind: keyof typeof DECLARED, lockName?: string) =>
  runDefinition(
    { [EVAL_DEFINITION]: true, [kind]: DECLARED[kind] },
    {
      label: `${kind}.eval.mjs`,
      trials: undefined,
      host: undefined,
      viewOf: diskView,
      lockName,
    },
  );

test.each(["runEval", "measureTriggerRate", "measureSelectionMatrix"] as const)(
  "--check with no lock fails %s without starting the harness",
  async (kind) => {
    await inScratchRepo("check", async ({ started }) => {
      const outcome = await runIn(kind, "evals/x.eval.mjs");
      assert.notEqual(outcome.kind, "passed");
      assert.notEqual(outcome.kind, "measured");
      // Guards: a CI `--check` never spends a run, whatever the measurement (#1239).
      assert.equal(started(), false);
    });
  },
);

test("--check replays a recorded selection matrix without starting the harness", async () => {
  const recorded = {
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
  await inScratchRepo("check", async ({ dir, started, forget }) => {
    await measureSelectionMatrixLocked(SELECTION, {
      lockName: "evals/sel.eval.mjs",
      viewOf: diskView,
      measure: () => Promise.resolve(recorded),
      lock: { mode: "update", dir: join(dir, DEFAULT_LOCK_DIR) },
    });
    // Recording asks the harness for its version; only the check is watched.
    forget();
    const outcome = await runIn("measureSelectionMatrix", "evals/sel.eval.mjs");
    assert.equal(outcome.kind, "measured");
    assert.deepEqual(
      outcome.kind === "measured" ? outcome.report : undefined,
      recorded,
    );
    assert.equal(started(), false);
  });
});
