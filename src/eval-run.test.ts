/**
 * The exit codes `src/eval-run.ts` answers with, and what its preflight
 * refuses before `skipIf`. The run itself is exercised through child
 * processes in `entries/eval.test.ts` and `eval-entry.test.ts`.
 */
import { it, test } from "vitest";
import assert from "node:assert/strict";

import { EXIT, exitCodeFor } from "./core/exit-code.js";

import {
  UNANSWERED_STUB_EXIT_CODE,
  UNANSWERED_STUB_VERB_EXIT,
} from "./eval-entry.js";
import { EVAL_DEFINITION } from "./eval-define.js";
import { diskView } from "./host/disk-view.io.js";
import { evalKitMachine } from "./host/eval-kit-machine.io.js";
import { sharedSuite } from "./testing/harnesses.test-support.js";
import type { HarnessAdapter } from "./core/adapter.js";
import type {
  AgentRunArgs,
  ParsedModelRun,
  RunOut,
} from "./core/eval-driver.js";
import type { GateView } from "./core/eval-kit/gate-types.js";
import type { Run } from "./core/eval-kit/run.js";
import type { EngineSamples, ReduceInput } from "./core/eval-kit/samples.js";
import { stat } from "./core/eval-kit/stat-build.js";
import type { Stat } from "./core/eval-kit/stat.js";
import {
  exitCodeOf,
  publicExitCodeOf,
  runDefinition,
  type EvalOutcome,
} from "./eval-run.js";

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

/** `base`, its live runner and parser replaced: every run says `reply`. */
async function fakeHarness(
  base: HarnessAdapter,
  reply: string,
  seen: AgentRunArgs[] = [],
): Promise<HarnessAdapter> {
  if (!base.harnessTesting) throw new Error("not a live adapter");
  const live = await base.liveDriver();
  const runner = (a: AgentRunArgs) => {
    seen.push(a);
    return Promise.resolve({ code: 0, stdout: reply });
  };
  const parse = (out: RunOut): ParsedModelRun => ({
    ...live.evalDriver.parse({ code: 0, stdout: "" }),
    output: out.stdout,
  });
  return {
    ...base,
    liveDriver: () =>
      Promise.resolve({
        ...live,
        evalDriver: { ...live.evalDriver, runner, parse },
      }),
  };
}

const kitRate = stat<number, number, { readonly n: number }>(
  { id: "t:rate" },
  (xs) => xs.filter((x) => x.value === 1).length / xs.length,
);

/** A six-concept description whose score is 1 when the agent said "yes". */
const kitDefinition = (patch: object = {}) => ({
  [EVAL_DEFINITION]: true,
  cases: () => [{ n: 0 }],
  trials: 2,
  sandbox: { dangerouslyUnsandboxed: "unit test: a fake runner" },
  task: () => ({ prompt: "say yes" }),
  score: (run: Run) => (run.output === "yes" ? 1 : 0),
  report: (
    s: EngineSamples<{ readonly n: number }, number>,
    i: ReduceInput,
  ) => ({ rate: kitRate(s, i) }),
  assert: (r: GateView<{ readonly rate: Stat<number> }>) => r.rate.atLeast(0.9),
  ...patch,
});

/** Run `definition` on `adapter`, every agent run answering `reply`. */
const kitRunner =
  (adapter: HarnessAdapter) =>
  async (
    definition: object,
    reply: string,
    o: { readonly trials?: number; readonly seen?: AgentRunArgs[] } = {},
  ) =>
    runDefinition(definition, {
      label: "kit.eval.mjs",
      trials: o.trials,
      host: undefined,
      viewOf: diskView,
      adapter: await fakeHarness(adapter, reply, o.seen),
      machine: evalKitMachine,
    });

const kitVerdictCases = (adapter: HarnessAdapter): void => {
  const runKit = kitRunner(adapter);

  it("a six-concept description runs on the harness, and its claim decides the exit code", async () => {
    const pass = await runKit(kitDefinition(), "yes");
    // Guards: a TRUE claim over measured runs passes (exit 0).
    assert.equal(pass.kind, "passed");
    assert.equal(exitCodeOf(pass), 0);
    const fail = await runKit(kitDefinition(), "no");
    // Guards (P0): a FALSE claim fails the run, never exit 0.
    assert.equal(fail.kind, "failed");
    assert.notEqual(exitCodeOf(fail), 0);
  });

  it("a six-concept run that left no evidence never passes", async () => {
    const lost = await runKit(
      kitDefinition({
        score: (_run: Run, ctx: { cannotTell: (why: string) => unknown }) =>
          ctx.cannotTell("no field"),
      }),
      "yes",
    );
    // Guards (P0): unknown evidence is a failed run, whatever the claim would say.
    assert.equal(lost.kind, "failed");
    assert.notEqual(exitCodeOf(lost), 0);
  });
};

const kitRunCases = (adapter: HarnessAdapter): void => {
  const runKit = kitRunner(adapter);
  it("a six-concept description takes the runner's trial override and is measured without assert", async () => {
    const seen: AgentRunArgs[] = [];
    const measured = await runKit(kitDefinition({ assert: undefined }), "yes", {
      trials: 3,
      seen,
    });
    // Guards: `--trials` reaches the new form too, and no gate is never a pass.
    assert.equal(measured.kind, "measured");
    assert.equal(seen.length, 3);
  });

  it("a six-concept description that does not parse is refused, and none of its pieces runs", async () => {
    const called: string[] = [];
    const piece = (name: string) => () => {
      called.push(name);
      throw new Error(`${name} ran`);
    };
    const outcome = await runKit(
      {
        [EVAL_DEFINITION]: true,
        cases: piece("cases"),
        trials: 0,
        task: piece("task"),
        score: piece("score"),
        report: piece("report"),
        skipIf: piece("skipIf"),
      },
      "yes",
    );
    // Guards: a malformed new-form eval is refused before anything runs.
    assert.equal(outcome.kind, "refused");
    assert.deepEqual(called, []);
  });
};

sharedSuite("a six-concept description through runDefinition", (adapter) => {
  kitVerdictCases(adapter);
  kitRunCases(adapter);
});
