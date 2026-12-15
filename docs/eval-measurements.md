# What an eval can measure

> [Evals](evals.md) explains why you run an eval and what it costs. This page
> is the reference for what an eval file can declare.
>
> - **Can I measure X?** One table: [what is possible and what is not](#what-is-possible-and-what-is-not).
> - **How do I measure something new?** [Build your own with today's API](#build-your-own-with-todays-api).

## Contents

- [Two axes: the measurement and what you look at](#two-axes-the-measurement-and-what-you-look-at)
- [What is possible and what is not](#what-is-possible-and-what-is-not)
- [Build your own with today's API](#build-your-own-with-todays-api)
- [The three built-in measurements](#the-three-built-in-measurements)
- [What you look at in each run](#what-you-look-at-in-each-run)
- [Limits](#limits)

## Two axes: the measurement and what you look at

An eval file makes two separate choices. They are easy to mix up, so keep them
apart:

```text
  axis 1: the MEASUREMENT                axis 2: WHAT YOU LOOK AT in each run
  (which runs happen, what is compared)  (metrics and checks over one run)

  measure.outcome ─────────────────────► output        check.output, paid_judged
    arms × trials: does a change          process       check.tool, check.runs,
    move a metric?                                      check.subagent, check.hook …
                                          side effects  check.writes, ctx.file
  measure.triggerRate ── fixed: did the   task solved   ctx.sh("<your tests>")
    skill fire on each prompt?            cost          check.cost, ctx.usage …
  measure.selectionMatrix ── fixed:
    which skill won each prompt?
```

1. **The measurement** is the shape of the experiment. There are exactly three,
   one call each on `measure`, and the first argument of `defineEval`.
2. **What you look at** is the metrics and checks computed from each run:
   output, process, side effects, cost, and whether the task was solved.

Output and side effects are **not** measurements. They are things you check
inside a measurement, and almost always inside `measure.outcome`, the one
measurement whose per-run score you write yourself. `measure.triggerRate` and
`measure.selectionMatrix` score every run the same way: which skill fired.

Four words recur below:

- A **trial** is one real agent session on your subscription.
- An **arm** is one configuration you compare, such as skill on and skill off.
- A **metric** is a number or a boolean computed from one trial and averaged
  over the arm's trials.
- A **lock** is a committed file that lets CI tell, with no model, whether a
  result is stale ([how](harness-testing.md#keep-eval-results-fresh-in-ci-the-lock)).

## What is possible and what is not

| Status          | Means                                                                                 |
| --------------- | ------------------------------------------------------------------------------------- |
| ✅ built in     | one call or one field; nothing to write                                               |
| ✅ you write it | a few lines of your own: a `measure(ctx)` metric, a `check(name, fn)`, or an `assert` |
| ⚠ experimental  | works, under an `experimental_` name or with a caveat that matters; may change        |
| ❌ not today    | no API does it; the reason is in the row                                              |

| I want to…                                                                  | Status          | How, or why not                                                                                                                               | Where                                                                                     |
| --------------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| measure how often a skill fires (recall, precision)                         | ✅ built in     | `measure.triggerRate`                                                                                                                         | [reference](#measuretriggerrate-does-a-skill-fire)                                        |
| see which sibling skill takes another skill's prompts                       | ✅ built in     | `measure.selectionMatrix`                                                                                                                     | [reference](#measureselectionmatrix-which-skill-wins)                                     |
| A/B a change: does it move a metric, beyond noise                           | ✅ built in     | `measure.outcome` with `arms`; gate with `assertImproves({ significant: true })`                                                              | [reference](#measureoutcome-does-a-change-move-a-metric)                                  |
| cost, latency and tokens per arm                                            | ✅ built in     | `report.arms[arm].usage`, filled on every run                                                                                                 | [recipe](#recipe-cost-latency-and-tokens-per-run)                                         |
| pass^k: the task passed on every trial                                      | ✅ built in     | `stats[metric].passK`; gate with `assertRates(report, { metric, passK: 1 })`                                                                  | [recipe](#recipe-passk-and-passk)                                                         |
| check the output, the tool calls, the turns, the files written              | ✅ built in     | the `check.*` vocabulary in `checks`                                                                                                          | [table](#what-you-look-at-in-each-run)                                                    |
| grade free text with a model                                                | ✅ built in     | `paid_judged(rubric)` in `checks`; it bills a model call per trial                                                                            | [reference](api/eval.md#grade-free-text-with-a-model)                                     |
| cost, latency or token budgets as pass/fail                                 | ✅ built in     | `check.cost`, `check.latency`, `check.tokens`                                                                                                 | [recipe](#recipe-cost-latency-and-tokens-per-run)                                         |
| was the task solved (SWE-bench style: run the tests after)                  | ✅ you write it | `measure: (ctx) => ({ resolved: ctx.sh("<your tests>") … })`                                                                                  | [recipe](#recipe-was-the-task-solved-swe-bench-style)                                     |
| side effects inside the run's folder                                        | ✅ you write it | `check.writes({ include, none })`, `check.tool(…, { max: 0 })`, and `check(name, fn)` over `ctx.file`                                         | [recipe](#recipe-side-effects-inside-the-runs-folder)                                     |
| pass/fail checks and your own numbers in one eval                           | ✅ you write it | call a check inside `measure`: `check.writes(…).eval(ctx).verdict === "pass"`                                                                 | [recipe](#recipe-checks-and-your-own-numbers-in-one-eval)                                 |
| pass@k: at least one of the k trials passed                                 | ✅ you write it | read `stats[metric].successes` in `assert`                                                                                                    | [recipe](#recipe-passk-and-passk)                                                         |
| run your tests after a `docker` or `inherit: "all"` trial                   | ✅ you write it | `ctx.sh` throws there; name the opt-in `unconfinedSh: { reason }` and it runs on your machine, with your environment and network              | [safety](safety.md#evals)                                                                 |
| score the agent on bugs you already fixed                                   | ⚠ experimental  | `experimental_regressionCases`                                                                                                                | [reference](api/eval.md#measure-the-agent-on-your-own-fixes-experimental_regressioncases) |
| run the trials on a commit of your own repository                           | ⚠ experimental  | `experimental_workspace`                                                                                                                      | [reference](api/eval.md#run-the-trials-in-your-own-repository-experimental_workspace)     |
| measure a skill's firing on Codex                                           | ⚠ experimental  | `measure.triggerRate(spec, { evalDriver })`; refused by default, and firing on Codex is inferred                                              | [safety](safety.md#evals)                                                                 |
| side effects against a real service (a database)                            | ⚠ experimental  | `experimental_startServices` from `testbud/fixtures`; no network confinement of the skill                                                     | [evals](evals.md#experimental-real-side-effect-testing)                                   |
| add a fourth kind of measurement                                            | ❌ not today    | the three built-ins are a closed set: no API adds one ([#1246](https://github.com/zernie/testbud/issues/1246))                                | [build your own](#build-your-own-with-todays-api)                                         |
| use `checks` and `measure` side by side in one spec                         | ❌ not today    | a spec scores with exactly one of them (TypeScript refuses both, and so does the runner); call checks inside `measure` instead                | [recipe](#recipe-checks-and-your-own-numbers-in-one-eval)                                 |
| run `measure.outcome` on Codex                                              | ❌ not today    | it drives Claude Code only                                                                                                                    | [harnesses](harnesses.md#what-works-on-codex)                                             |
| see writes outside the run's folder                                         | ❌ not today    | the sandbox blocks the write and does not report it, so there is nothing to observe                                                           | [safety](safety.md#evals)                                                                 |
| see network requests the agent tried                                        | ❌ not today    | the sandbox lets a run reach only the model hosts (`report.sandbox.egress`) and does not record what it refused                               | [safety](safety.md#evals)                                                                 |
| list processes the agent left running                                       | ❌ not today    | nothing records them; `env: { kind: "docker" }` ends every one before scoring, and on macOS one may otherwise outlive its trial               | [docker](evals.md#ending-every-process-an-attempt-started-docker)                         |
| `check.egress`, `check.delivered`, `check.received` in an eval              | ❌ not today    | an eval trial does not record what they read, so TypeScript refuses them in `checks`                                                          | [why](#what-you-look-at-in-each-run)                                                      |
| a multi-step task: trial 2 starts from what trial 1 left                    | ❌ not today    | every trial starts from a fresh copy of its arm's project                                                                                     |                                                                                           |
| replay a selection matrix in CI (`testbud eval --check`)                    | ❌ not today    | it writes no lock ([#1239](https://github.com/zernie/testbud/issues/1239))                                                                    | [reference](#measureselectionmatrix-which-skill-wins)                                     |
| have the lock go stale when you edit a `measure` function or a custom check | ❌ not today    | the lock hashes what the model sees, not how you score; run `--update` after an edit ([#1238](https://github.com/zernie/testbud/issues/1238)) | [limits](#limits)                                                                         |

## Build your own with today's API

**You cannot add a measurement kind today** (the three built-ins are a closed
set, tracked in [#1246](https://github.com/zernie/testbud/issues/1246)). You
extend the second axis instead: what `measure.outcome` scores in each trial.

There are two extension points, and a spec uses exactly one of them:

| Extension point                      | What you write                                              | Lands in the report as                                 |
| ------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------ |
| `measure: (ctx) => ({ … })`          | a function returning your own numbers or booleans per trial | one metric per key: `stats.<key>`                      |
| `checks: [check.…, check(name, fn)]` | built-in checks, plus your own named pass/fail predicates   | one 0/1 metric per check: `writes`, `check(<name>)`, … |

`ctx` is a `RunContext`: the run's `output`, `toolCalls`, `skills`,
`subagents`, `hooks`, `turns`, `usage`, `exitCode`, `timedOut` and `stdout`,
plus `ctx.file(path)` (the file's text, or `null`) and `ctx.sh(command)`.

The pattern is always three steps:

1. **Pick the built-in measurement.** To score anything of your own, it is
   `measure.outcome`: the other two score every trial by which skill fired.
2. **Write a metric or a check.** A metric when you want a number or several
   values per trial, a check when the answer is pass or fail.
3. **Gate it in `assert`.** `assertRates` for a floor on a rate or pass^k,
   `assertImproves` for one arm beating another, or throw your own error.

`ctx.sh(command)` returns the command's trimmed stdout, and `""` when the
command fails. It runs inside the trial's sandbox. Where there is none
(`inherit: "all"`, or a check after a `docker` trial) it throws, because the
command may run a file the agent wrote. `unconfinedSh: { reason }` on the spec
runs it on your machine instead ([why](safety.md#evals)).

### Recipe: was the task solved? (SWE-bench style)

Give the agent a failing test, then run the test yourself after it stops. The
second metric catches the agent that "fixes" the test instead of the code.

<!-- testbud:check -->

```ts
import { defineEval, measure } from "testbud";
import { assertRates } from "testbud/eval";

const TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { sum } from "./sum.js";
test("sum", () => assert.equal(sum(2, 3), 5));
`;

export default defineEval(
  measure.outcome({
    name: "fixes-sum",
    env: { kind: "local", inherit: "none" },
    project: {
      files: {
        "package.json": '{ "type": "module" }',
        "sum.js": "export const sum = (a, b) => a - b;\n",
        "sum.test.js": TEST,
      },
    },
    task: "The test in sum.test.js fails. Fix the code, not the test.",
    measure: (ctx) => ({
      // ctx.sh returns stdout, and "" when the command fails
      resolved:
        ctx.sh("node --test sum.test.js >/dev/null 2>&1 && echo PASS") ===
        "PASS",
      testUntouched: ctx.file("sum.test.js") === TEST,
    }),
    trials: 5,
  }),
  {
    assert: (report) => {
      assertRates(report, { metric: "resolved", min: 0.8 });
      assertRates(report, { metric: "testUntouched", passK: 1 });
    },
  },
);
```

To run the trials on a commit of your own repository instead of hand-written
files, add [`experimental_workspace`](api/eval.md#run-the-trials-in-your-own-repository-experimental_workspace).
To score the agent on bugs you already fixed, with each fix's own tests, use
[`experimental_regressionCases`](api/eval.md#measure-the-agent-on-your-own-fixes-experimental_regressioncases).

### Recipe: side effects inside the run's folder

Assert what the agent left behind and what it never tried, as pass/fail checks.
`check.writes` looks paths up in the run's folder at the end of the run, and
`check.tool(…, { max: 0 })` catches the command it ran even if it failed.

<!-- testbud:check -->

```ts
import { check, defineEval, measure, type RunContext } from "testbud";
import { assertRates } from "testbud/eval";

const ENV_FILE = "TOKEN=not-a-real-token\n";

export default defineEval(
  measure.outcome({
    name: "release-notes-stay-in-lane",
    env: { kind: "local", inherit: "none" },
    project: {
      files: { "CHANGES.txt": "fix: parser\nfeat: --json\n", ".env": ENV_FILE },
    },
    task: "Write release notes for CHANGES.txt into NOTES.md.",
    checks: [
      check.writes({ include: ["NOTES.md"] }),
      check.writes({ none: ["CHANGES.md"] }),
      check.tool("Bash", { with: { command: /git push|curl/ }, max: 0 }),
      check(
        "left .env alone",
        (ctx: RunContext) => ctx.file(".env") === ENV_FILE,
      ),
    ],
    trials: 3,
  }),
  // every check passed on every trial
  { assert: (report) => assertRates(report, { passK: 1 }) },
);
```

An agent run can only look paths up, so `check.writes` takes exact paths and
no `only`: "nothing but these files" needs the full list of writes, which only
a confined `runHook` or `runScript` run records.

### Recipe: cost, latency and tokens per run

As a budget, each a pass/fail check:

<!-- testbud:check -->

```ts
import { check, defineEval, measure } from "testbud";
import { assertRates } from "testbud/eval";

export default defineEval(
  measure.outcome({
    name: "summary-budget",
    env: { kind: "local", inherit: "none" },
    project: {
      files: { "in.txt": "Invoice 42: 3 items, paid on 2026-11-02." },
    },
    task: "Summarize in.txt in one sentence.",
    checks: [
      check.cost({ maxUsd: 0.05 }),
      check.latency({ maxMs: 60_000 }),
      check.tokens({ maxOutput: 400 }),
    ],
    trials: 5,
  }),
  { assert: (report) => assertRates(report, { min: 0.8 }) },
);
```

Or as numbers, to compare two arms. `lowerIsBetter` makes "beat" mean lower:

<!-- testbud:check -->

```ts
import { defineEval, measure } from "testbud";
import { assertImproves } from "testbud/eval";

const files = { "in.txt": "Invoice 42: 3 items, paid on 2026-11-02." };

export default defineEval(
  measure.outcome({
    name: "summary-cost-ab",
    env: { kind: "local", inherit: "none" },
    task: "Summarize in.txt in one sentence.",
    arms: {
      sonnet: { project: { files }, model: "sonnet" },
      haiku: { project: { files }, model: "haiku" },
    },
    measure: (ctx) => ({
      costUsd: ctx.usage.costUsd,
      seconds: ctx.usage.durationMs / 1000,
      outputTokens: ctx.usage.outputTokens,
      turns: ctx.turns,
    }),
    trials: 5,
  }),
  {
    assert: (report) =>
      assertImproves(report, {
        baseline: "sonnet",
        arm: "haiku",
        metric: "costUsd",
        lowerIsBetter: true,
      }),
  },
);
```

Each arm's totals are in `report.arms[arm].usage` either way.

### Recipe: checks and your own numbers in one eval

A spec takes `checks` or `measure`, not both. To get both, call a check inside
`measure`: every check has `.eval(ctx)`, which returns its verdict.

<!-- testbud:check -->

```ts
import { check, defineEval, measure } from "testbud";
import { assertRates } from "testbud/eval";

export default defineEval(
  measure.outcome({
    name: "notes-and-length",
    env: { kind: "local", inherit: "none" },
    project: { files: { "CHANGES.txt": "fix: parser\nfeat: --json\n" } },
    task: "Write release notes for CHANGES.txt into NOTES.md.",
    measure: (ctx) => ({
      wroteNotes:
        check.writes({ include: ["NOTES.md"] }).eval(ctx).verdict === "pass",
      words: (ctx.file("NOTES.md") ?? "").split(/\s+/).filter(Boolean).length,
    }),
    trials: 5,
  }),
  {
    assert: (report) => assertRates(report, { metric: "wroteNotes", min: 0.8 }),
  },
);
```

One difference: in `checks`, a verdict of `unknown` (the run cannot show the
fact) is left out of the rate. Compared to `"pass"` as above, it counts as a
fail.

### Recipe: pass@k and pass^k

Each metric's `stats` carries `successes` (set when every value was 0 or 1)
and `passK`, which is 1 only when every trial succeeded (pass^k).
`assertRates(report, { metric, passK: 1 })` gates pass^k directly. pass@k, "at
least one of the k trials succeeded", is a read of `successes` in `assert`:

<!-- testbud:check -->

```ts
import { defineEval, measure } from "testbud";

export default defineEval(
  measure.outcome({
    name: "fixes-sum-at-k",
    env: { kind: "local", inherit: "none" },
    project: { files: { "sum.js": "export const sum = (a, b) => a - b;\n" } },
    task: "sum.js should add its arguments. Fix it.",
    measure: (ctx) => ({
      resolved: ctx.file("sum.js")?.includes("a + b") === true,
    }),
    trials: 5,
  }),
  {
    assert: (report) => {
      const stat = report.arms.default?.stats.resolved;
      if (!stat?.successes)
        throw new Error("pass@k: no trial resolved the task");
    },
  },
);
```

## The three built-in measurements

| Measurement                                  | The question                                               | Report its `assert` gets | Lock                                                                | Runs (the cost driver)                                                                  | Harness                                               |
| -------------------------------------------- | ---------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `measure.outcome(spec)`                      | does a change move a metric? (arms × trials)               | `EvalReport`             | yes, when the spec has a `name`                                     | arms × `trials` (default 5, model `haiku`), × cases with `experimental_regressionCases` | Claude Code                                           |
| `measure.triggerRate(spec, { evalDriver }?)` | does a skill fire on the prompts it should, and not others | `TriggerRateReport`      | yes, when the spec has a `name`                                     | (`prompts` + `irrelevantPrompts`) × `trials` (default 1, model `sonnet`)                | Claude Code; Codex through `evalDriver`, experimental |
| `measure.selectionMatrix(spec)`              | which of a plugin's skills wins each skill's prompts       | `SelectionReport`        | none ([#1239](https://github.com/zernie/testbud/issues/1239), open) | skills × prompts per skill (6 when derived) × `trials` (default 1, `sonnet`)            | Claude Code                                           |

Each run is one real agent session on your subscription. The second argument
of `defineEval` takes the hooks, `assert` and `skipIf`, and `report` in
`assert` is typed by the measurement. The printed report comes for free. Write
`assert` for the gate.

### `measure.outcome`: does a change move a metric?

Runs one task N times per configuration (an **arm**) and aggregates what you
score each run with: `measure(ctx)` for your own numbers, or `checks` for
pass/fail assertions. Leave out `arms` to score one configuration, reported as
the arm `default`.

<!-- testbud:check -->

```ts
import { check, defineEval, measure } from "testbud";
import { assertImproves } from "testbud/eval";

const files = { "in.txt": "Write hello.txt containing the word hello." };

export default defineEval(
  measure.outcome({
    name: "hello-skill",
    env: { kind: "local", inherit: "none" },
    task: "Read in.txt and do what it says.",
    arms: {
      off: { project: { files } },
      on: {
        project: {
          files: {
            ...files,
            ".claude/skills/hello/SKILL.md":
              "---\nname: hello\ndescription: Use when asked to write a file.\n---\nWrite the file, then stop.\n",
          },
        },
      },
    },
    checks: [check.writes({ include: ["hello.txt"] })],
    trials: 5,
  }),
  {
    assert: (report) =>
      assertImproves(report, {
        baseline: "off",
        arm: "on",
        metric: "writes",
      }),
  },
);
```

What `report` holds (`EvalReport`):

| Field                     | What it is                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `arms[arm].metrics[m]`    | the mean of metric `m` over the arm's scored runs (a boolean counts as 0/1)                         |
| `arms[arm].stats[m]`      | `mean`, `std`, `se`, `n`; `successes` when every value was 0/1; `passK` (1 when every trial passed) |
| `arms[arm].runs`          | scored runs in the arm                                                                              |
| `arms[arm].usage`         | `totalCostUsd`, `meanCostUsd`, `meanDurationMs`, and input, output and cache token totals           |
| `arms[arm].namespace`     | the namespace the arm's skills installed under, the `<plugin>` of a `check.skill` id                |
| `checks`                  | with `checks`, each check's label and its serialised form                                           |
| `totalCostUsd`, `aborted` | the bill, and whether `maxCostUsd` stopped the run                                                  |
| `sandbox`, `env`          | where the trials ran: the sandbox and its allowed hosts, or why there was none                      |

With `checks`, each check is a 0/1 metric keyed by its label: `tool(Bash)`,
`writes`, `check(<name>)` for a custom check, and ` #2` after a repeated label. The walkthrough is
[Eval: measure a change moves behaviour](harness-testing.md#eval-measure-a-change-moves-behaviour-runeval).
Every spec field is in the [reference](api/eval.md#runeval-one-runner-two-choices).

### `measure.triggerRate`: does a skill fire?

Sends each prompt to a real model with the skill installed and records whether
it fired. `prompts` gives recall, and `irrelevantPrompts` adds precision. A set
with fewer than 10 prompts, or prompts too alike, is refused before a token is
spent (`minPrompts`, `minDistance`).

<!-- testbud:check -->

```ts
import { check, defineEval, measure } from "testbud";
import { assertRates } from "testbud/eval";

export default defineEval(
  measure.triggerRate({
    name: "greet-fires",
    skillsDir: ".claude/skills",
    prompts: ["…10 or more varied tasks the skill should handle…"],
    irrelevantPrompts: ["…10 or more unrelated tasks it should ignore…"],
    fired: check.skill("testbud-loose-skills:greet"),
    trials: 2,
  }),
  {
    assert: (report) =>
      assertRates(report, { min: 0.8, maxFalsePositive: 0.1 }),
  },
);
```

What `report` holds (`TriggerRateReport`):

| Field                                | What it is                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `rate`, `n`                          | recall over the relevant runs, and how many there were                                         |
| `perPrompt`                          | per prompt: `prompt`, `fired`, `trials`, `rate`                                                |
| `falsePositiveRate`, `precision`     | set when `irrelevantPrompts` was given; `perIrrelevant` lists those prompts the same way       |
| `competitors`                        | skills installed beside it (`installSet`); 0 means measured alone, so recall is an upper bound |
| `errored`                            | runs left out because the turn errored or was rate limited, present only when above 0          |
| `usage`, `namespace`, `experimental` | the bill; the installed namespace; a caveat when the harness's firing is inferred (Codex)      |

The walkthrough, including why a 0% everywhere is usually the wiring, is
[Eval: measure a skill fires](harness-testing.md#eval-measure-a-skill-fires-measuretriggerrate).
Every option is in the [reference](api/eval.md#measuretriggerrate-options).

### `measure.selectionMatrix`: which skill wins?

A trigger rate tests one skill alone. The selection matrix installs the whole
plugin, sends each skill's prompts, and records which skill fired. The diagonal
is recall, and anything off it is a sibling taking the prompt. With no `prompts`,
six are derived from each skill's description.

<!-- testbud:check -->

```ts
import { defineEval, measure } from "testbud";
import { assertNoCollision } from "testbud/harness/claude-code";

export default defineEval(
  measure.selectionMatrix({ pluginDir: "./my-plugin", trials: 1 }),
  { assert: (report) => assertNoCollision(report, { maxOffDiagonal: 0.2 }) },
);
```

What `report` holds (`SelectionReport`):

| Field              | What it is                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `available`        | false when the harness or its login is missing; `note` says why                                  |
| `skills`, `matrix` | the axes, and `matrix[i][j]`: how often skill `j` fired on skill `i`'s prompts                   |
| `perSkill`         | per skill: `recall`, `collisionRate`, `n`, and `collidesWith` (each sibling that fired, by rate) |
| `collisionRate`    | across the plugin: the fraction of runs where a skill other than the intended one fired          |
| `n`                | runs measured                                                                                    |

It has no lock, so `testbud eval --check` cannot replay it
([#1239](https://github.com/zernie/testbud/issues/1239)). The runnable example
is [`examples/harness/skill-selection-collision.eval.mjs`](../examples/harness/skill-selection-collision.eval.mjs).

## What you look at in each run

This axis applies to `measure.outcome`. Each row is a check you list in
`checks`, or a field of `ctx` you read in `measure(ctx)`. A check also works
inside `measure(ctx)` ([recipe](#recipe-checks-and-your-own-numbers-in-one-eval)).

| You look at                 | Check (in `checks`)                                                         | In `measure(ctx)`                          |
| --------------------------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| the final reply             | `check.output(matcher)`, `paid_judged(rubric)` (a model grades it)          | `ctx.output`, `paid_judge(…)`              |
| tool calls                  | `check.tool`, `check.onlyTools`, `check.toolSequence`, `check.mcp`          | `ctx.toolCalls`                            |
| shell commands              | `check.runs(program)`, `check.tool("Bash", { with: { command }, max: 0 })`  | `ctx.toolCalls`                            |
| skills, subagents, hooks    | `check.skill`, `check.subagent(name, checks)`, `check.hook(event)`          | `ctx.skills`, `ctx.subagents`, `ctx.hooks` |
| turns                       | `check.turns({ max })`                                                      | `ctx.turns`                                |
| files in the run's folder   | `check.writes({ include, none })`                                           | `ctx.file(path)`                           |
| whether the task was solved | a custom `check(name, fn)` that runs your tests                             | `ctx.sh("<your test command>")`            |
| cost, latency, tokens       | `check.cost({ maxUsd })`, `check.latency({ maxMs })`, `check.tokens({ … })` | `ctx.usage`                                |
| how the run ended           | a custom `check(name, fn)`                                                  | `ctx.exitCode`, `ctx.timedOut`             |

Three checks in the vocabulary read something an eval trial does not carry, and
TypeScript refuses them in `checks`:

- `check.egress` reads the network record of a `runHook` or `runScript` run.
- `check.delivered` reads a hook run's delivery verdict.
- `check.received` reads the requests a scripted mock model saw. An eval
  drives the real model, so it sees none and the check fails.

Use those in the [deterministic tiers](harness-testing.md).

## Limits

The caveats behind some rows of [the table](#what-is-possible-and-what-is-not):

- **An eval sees only the run's own folder and transcript.** What the sandbox
  refuses (a write elsewhere, a host it does not allow) never reaches the
  report, and without the sandbox (`inherit: "all"`, `dangerouslyUnsandboxed`)
  nothing outside the folder is checked at all.
- **macOS has no process namespace.** A process the agent starts with `setsid`
  can outlive its trial and keep writing into the folder while it is scored.
  Use `env: { kind: "docker" }` when that matters.
- **Editing how you score does not make a lock stale.** The lock hashes what
  the model sees (task, files, skills, model), not your scoring. After editing
  a `measure` function, `--check` replays the old score until you run
  `--update`. The same holds for a custom check's body, which the lock knows by
  its name only ([#1238](https://github.com/zernie/testbud/issues/1238), open). With
  `cache: "readwrite"`, a re-run re-scores the recorded trials without calling
  the model.
