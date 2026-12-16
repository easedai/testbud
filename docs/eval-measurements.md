# What an eval can measure

> [Evals](evals.md) explains why you run an eval and what it costs. This page
> is the reference for what an eval file can declare, and how to write your own.
>
> - **I want a number for my skill.** Start with the [batteries](#the-batteries): trigger rate first.
> - **Can I measure X?** [What is possible and what is not](#what-is-possible-and-what-is-not).
> - **How do I measure something new?** [Build your own with today's API](#build-your-own-with-todays-api).
>
> The code on this page is written for the eval API as it is being built:
> `defineEval` and the batteries come from `testbud/eval`, the built-in pieces
> from `testbud/eval/score`, and the test helper from `testbud/eval/testing`.

## Contents

- [What an eval is](#what-an-eval-is)
- [The batteries](#the-batteries)
- [Build your own with today's API](#build-your-own-with-todays-api)
- [The claims in `assert`](#the-claims-in-assert)
- [What testbud promises about missing runs](#what-testbud-promises-about-missing-runs)
- [What is possible and what is not](#what-is-possible-and-what-is-not)
- [Locks and `--check`](#locks-and---check)

## What an eval is

An eval is one object with six parts. Every part is data or a plain function,
and `defineEval` only declares it: nothing runs until `testbud eval` does.

```text
  defineEval({ name, trials, ... })                               EVAL
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ cases ──► task ──► agent runs ──► score ──► report ──► assert            │
  │ CASE      TASK     (trials×,      SCORER    AGGREGATOR  ASSERT           │
  │ your      one      your           one       every       claims that      │
  │ data      request  subscription)  value     scored run  must hold        │
  │ per case  per case                per run   → report                     │
  └──────────────────────────────────────────────────────────────────────────┘
```

| Part           | What it is                                                                      | Written as                                                 |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **case**       | one input you care about: a prompt, a repository, an issue                      | `cases: () => [...]`                                       |
| **task**       | turns a case into the request for one agent run                                 | `task: (c) => ({ prompt: c.prompt, ... })`                 |
| **scorer**     | reads one finished run and returns one value: a boolean, a number, a label      | `score: passes(check.skill("my-plugin:greet"))`            |
| **aggregator** | reads every scored run and returns the report                                   | `report: summary({ rate: rate() })`                        |
| **eval**       | the object that holds the parts, plus `trials` (repetitions per case, required) | `defineEval({ ... })`                                      |
| **assert**     | the claims the report must satisfy for the eval to pass                         | `assert: (r) => r.rate.atLeast(0.6, (v) => v.interval.lo)` |

The slot for `score` holds **one** scorer and the slot for `report` holds
**one** aggregator. To score several things on the same run, combine scorers
with `scores({ ... })`, which returns one scorer under the names you chose
([an example](#two-scores-on-one-run)). The report works the same way with
`summary({ ... })`.

Four words recur below:

- A **trial** is one real agent session on your subscription. The engine runs
  every case `trials` times.
- A **statistic** (`Stat`) is a report value that remembers how much evidence is
  behind it: how many runs were planned, scored, errored or could not tell.
- A **claim** is one statement about a statistic, such as "the lower bound of
  the rate is at least 0.6". `assert` returns claims and the engine judges them.
- A **lock** is a committed file that lets CI tell, with no model, whether a
  result is stale ([how](#locks-and---check)).

## The batteries

A battery is a function that returns the parts of a whole eval for one common
question: `cases`, `task`, `score` and `report`. You spread it into
`defineEval` and add `name`, `trials` and `assert`. There are three:

| Battery           | Question it answers                                         |
| ----------------- | ----------------------------------------------------------- |
| `triggerRate`     | does a skill fire on the prompts it should, and only those? |
| `selectionMatrix` | which skill wins each prompt, and which skills collide?     |
| `abTest`          | does a change move a metric, beyond noise?                  |

Each battery is built only from public pieces, so anything it does you can do
by hand ([next section](#build-your-own-with-todays-api)).

### `triggerRate`: does a skill fire?

A skill's value starts with its description activating on the right task. Only
a real model decides that, so it is measured, not tested.

```ts
import { defineEval, triggerRate } from "testbud/eval";

export default defineEval({
  ...triggerRate({
    plugin: ".",
    skill: "my-plugin:greet",
    prompts: ["say hi to the team", "greet the new hire"],
    irrelevant: ["sum 2 and 3"],
  }),
  name: "greet-fires",
  trials: 5,
  assert: (r) => [
    r.rate.atLeast(0.6, (v) => v.interval.lo),
    r.falsePositiveRate.atMost(0.1, (v) => v.rate),
  ],
});
```

```bash
npx testbud eval greet.eval.ts   # 3 prompts × 5 trials = 15 runs
```

What the options mean:

- `skill` is spelled as it fires: the plugin name, a colon, the skill name. A
  bare `greet` is refused with the list of the plugin's skills, because a
  misspelled id would match nothing and read as "never fired".
- `prompts` measure **recall**: does the skill fire when it should.
- `irrelevant` adds **precision**: a description so broad that it hijacks
  unrelated work fails here. Without `irrelevant`, `falsePositiveRate` is not in
  the report's type.
- Bodies are stubbed by default, because firing is decided from the
  description before the body loads. That makes a run much cheaper.

The report holds `rate`, `perPrompt`, and `falsePositiveRate` and `precision`
when you gave `irrelevant`. Each rate is a `Stat` with the Wilson interval
beside the point value. The gate above reads the interval's **lower bound**
(`v.interval.lo`), so one lucky run of twenty cannot pass it.

All options are checked when you call `triggerRate(...)`, before any run: an
empty prompt list, a prompt listed twice, an option it does not know (`irelevant`),
or a `tools` list without `Skill` is refused with the fix.

**When every number reads 0, suspect the wiring first.** A run starts in an
empty working directory, so a prompt about a file that does not exist is one the
model is right to decline. Check the `skill` id and the `plugin` path first. A
skill that fires on no prompt at all is a real result; a skill the harness
cannot observe is not, and reads as unmeasured, never as 0%
([why](#what-testbud-promises-about-missing-runs)).

**A cheaper model is not a valid floor.** Selection is routing, not raw
capability, so a stronger model can route elsewhere. Measured on 2026-08-11 over
21 skills × 4 prompts, one trial each, against 37 competing skills: of 84 shared
prompts, 3 fired on haiku and not on sonnet, and one skill scored 1.00 on haiku
against 0.75 on sonnet. That is enough to reject "fires on the weak model, so it
fires on the strong one", and too little to say how often it breaks. The default
model is `sonnet`. To compare two models, run the same eval with `model` set
differently and read each `perPrompt` row. One trial per prompt is one
observation, so one difference is noise.

Swapping one part is a spread override. This keeps the battery's cases and
report and scores a different fact:

```ts
import { check } from "testbud";
import { defineEval, triggerRate } from "testbud/eval";
import { passes } from "testbud/eval/score";

const parts = triggerRate({
  plugin: ".",
  skill: "my-plugin:greet",
  prompts: ["say hi"],
});

export default defineEval({
  ...parts,
  name: "greet-writes-a-file",
  trials: 5,
  score: passes(check.writes({ include: ["greeting.txt"] })),
  assert: (r) => r.rate.atLeast(0.6, (v) => v.interval.lo),
});
```

### `selectionMatrix`: which skill wins?

Give each skill the prompts that should select it. The report says which skill
fired for each prompt and where two skills collide.

```ts
import { defineEval, selectionMatrix } from "testbud/eval";

export default defineEval({
  ...selectionMatrix({
    plugin: ".",
    prompts: {
      "my-plugin:greet": ["say hi"],
      "my-plugin:deploy": ["ship it to prod"],
    },
  }),
  name: "skills-do-not-collide",
  trials: 3,
  assert: (r) => [
    r.collisionRate.atMost(0.1, (v) => v.rate),
    r.perSkill.every((p) => p.recall.atLeast(0.8, (v) => v.rate)),
  ],
});
```

Every key is a skill as it fires, the same spelling `triggerRate` and
`check.skill` take. A key that names no skill, a key with no prompt, and an
unknown option are refused before any run. `perSkill` and `matrix` hold a row
only for a skill that has a planned prompt.

### `abTest`: does a change move a metric?

Run the same cases under two configurations and compare one score. You name the
two arms, say which is the baseline and which the treatment, and say which way
is better for every scored field.

```ts
import { check } from "testbud";
import { abTest, defineEval } from "testbud/eval";
import { passes, scores } from "testbud/eval/score";

export default defineEval({
  ...abTest({
    cases: () => [{ prompt: "Add a unit test for sum()" }],
    arms: {
      before: { project: "fixtures/before" },
      after: { project: "fixtures/after" },
    },
    task: (c) => ({ prompt: c.prompt }),
    score: scores({ tested: passes(check.tool("Write")) }),
    baseline: "before",
    treatment: "after",
    better: { tested: "higher" },
  }),
  name: "claude-md-moves-testing",
  trials: 10,
  assert: (r) => r.deltas.tested.equals("better", (v) => v.verdict),
});
```

- `better` is required for every scored field. A field with no direction does
  not compile, because a falling cost is not "worse" by default.
- The verdict is `better`, `worse` or `no-signal`. A boolean score uses
  disjoint Wilson intervals. A number uses Welch's t-test. `no-signal` means
  raise `trials`, and a claim over it is unknown, so the eval fails.
- Each arm's cost and duration are in the report (`r.usage.before.cost`), not a
  scored field. A run with no reported cost then loses only the cost figure,
  never the pass rate beside it.
- An arm against itself, a `baseline` that names no arm, and an alpha outside
  (0, 1) are refused when `abTest(...)` is called.

To test one skill with no on/off variant, skip `abTest` and score the output
directly, for example with `judged(rubric)` ([below](#what-testbud-ships-in-testbudevalscore)).

## Build your own with today's API

A battery is not privileged. It is a function that returns `cases`, `task`,
`score` and `report`, written with the same public pieces you can import. Four
kinds of piece:

| Piece                                         | From                 | What it is for                                     |
| --------------------------------------------- | -------------------- | -------------------------------------------------- |
| `scorer(meta, fn)`                            | `testbud/eval`       | attach an id and the options of your own scorer    |
| `aggregator(meta, fn)`                        | `testbud/eval`       | attach the same to a function over all scored runs |
| `stat(meta, fn)`                              | `testbud/eval`       | build a statistic that carries its own coverage    |
| built-in scorers, aggregators and combinators | `testbud/eval/score` | the vocabulary the batteries are made of           |

Here is the trigger-rate eval with no battery at all:

```ts
import { check } from "testbud";
import { defineEval } from "testbud/eval";
import { passes, rate, summary } from "testbud/eval/score";

export default defineEval({
  name: "greet-fires",
  cases: () => [
    { prompt: "say hi to the team" },
    { prompt: "greet the new hire" },
  ],
  trials: 5,
  task: (c) => ({ prompt: c.prompt, plugin: ".", stubSkillBodies: true }),
  score: passes(check.skill("my-plugin:greet")),
  report: summary({ rate: rate() }),
  assert: (r) => r.rate.atLeast(0.6, (v) => v.interval.lo),
});
```

`passes(check.skill(...))` turns a check from the `check.*` vocabulary into a
boolean scorer. `rate()` counts the booleans and returns a `Stat` with the
Wilson interval. `summary({ ... })` gathers aggregators into a record.

### Recipe: was the task solved? (SWE-bench style)

Give the agent a failing test, then run the real tests yourself after it stops.
`workspace` runs each trial on a sealed copy of a commit, and `hidden` copies
tests into the final tree only after the agent stops.

```ts
import { defineEval } from "testbud/eval";
import {
  all,
  passAtK,
  perCase,
  rate,
  summary,
  testsPass,
} from "testbud/eval/score";

type Issue = {
  id: string;
  repo: string;
  base: string;
  issue: string;
  hidden: string;
  failToPass: string;
  passToPass: string;
};
declare const issues: readonly Issue[];

const pytest = (command: string, report: string) => ({
  command: `${command} --junitxml=${report}`,
  report,
});

export default defineEval({
  name: "resolves-issues",
  cases: () => issues,
  trials: 5,
  task: (c) => ({
    prompt: c.issue,
    workspace: { source: c.repo, ref: c.base },
    hidden: c.hidden,
  }),
  score: all(
    testsPass((c) => pytest(c.failToPass, "f2p.xml")),
    testsPass((c) => pytest(c.passToPass, "p2p.xml")),
  ),
  report: summary({
    resolved: rate(),
    passAt3: passAtK(3),
    perIssue: perCase("id", rate()),
  }),
  assert: (r) => r.resolved.atLeast(0.3, (v) => v.interval.lo),
});
```

- `testsPass` reads the runner's **JUnit XML report**, not its exit code. Many
  runners exit 0 when they found no test at all, and only the report says which
  tests ran. A missing report, an unreadable one, a declared test absent from it
  or a timeout is a run that could not tell, never a failed test.
- `all(...)` takes boolean scorers only and says so in its type, so a number
  cannot slip in. A failed member wins over a member that could not tell.
- `trials: 5` with `passAtK(3)` leaves room for two lost runs per case before
  pass@3 is unmeasured.
- The runner must write JUnit XML (pytest, `node --test`, vitest, jest with
  `jest-junit`, `gotestsum` and `cargo nextest` do). For `make test` or a shell
  script, write a scorer over `run.sh` instead.

### Recipe: latency and cost

```ts
import { defineEval } from "testbud/eval";
import { count, latency, quantile, summary } from "testbud/eval/score";

export default defineEval({
  name: "summary-latency",
  cases: () => [
    {
      prompt: "Summarize in.txt in one sentence.",
      files: { "in.txt": "Invoice 42: 3 items." },
    },
  ],
  trials: 10,
  task: (c) => ({ prompt: c.prompt, project: { files: c.files } }),
  score: latency(),
  report: summary({ p95Ms: quantile(0.95), n: count() }),
  assert: (r) => r.p95Ms.atMost(60_000, (v) => v),
});
```

`latency()` is the engine's own clock, so it exists for every run. `cost()` is
what the harness reported, and a harness that reports no cost makes that run
**cannot tell** for cost, never a free run. To gate the cost of a whole eval, use
`usage()` in the report and claim over it: `r.usage.cost.atMost(0.5, (v) => v.mean)`.

### Two scores on one run

`scores({ ... })` returns one scorer under the names you chose. A third field
can hold a fact only one run can show, such as "both passed on the same
run", which two separate rates cannot recover.

```ts
import { check } from "testbud";
import { defineEval } from "testbud/eval";
import {
  all,
  over,
  passes,
  rate,
  scores,
  summary,
  testsPass,
} from "testbud/eval/score";

const fired = passes(check.skill("superpowers:test-driven-development"));
const solved = testsPass(() => ({
  command:
    "node --test --test-reporter=junit --test-reporter-destination=tests.xml",
  report: "tests.xml",
}));

export default defineEval({
  name: "tdd-skill-fires-and-fixes",
  cases: () => [
    {
      prompt: "The test in sum.test.js fails; fix the code.",
      repo: "fixtures/sum",
    },
  ],
  trials: 5,
  task: (c) => ({ prompt: c.prompt, workspace: { source: c.repo } }),
  score: scores({ fired, solved, both: all(fired, solved) }),
  report: summary({
    fired: over("fired", rate()),
    solved: over("solved", rate()),
    both: over("both", rate()),
  }),
  assert: (r) => r.both.atLeast(0.5, (v) => v.interval.lo),
});
```

If one field of a record could not be scored for a run, that whole run is lost
for every field and counts against `missing`. Score cost in a separate
statistic, as above, when you want a missing cost not to cost you the pass rate.

### Recipe: your own scorer and statistic

A scorer is a function from one finished run to one value. A statistic is built
with `stat()` from the scored runs. If your piece takes options, hand the engine
a `key` (the options as data) and a `schema` (any
[Standard Schema](https://standardschema.dev) validator: Effect, Valibot,
ArkType). The key goes into the lock, and the schema checks the options when
you build the piece, before any run.

```ts
import { Schema } from "effect";
import { defineEval, scorer, stat, type Run } from "testbud/eval";
import { over, rate, scores, summary } from "testbud/eval/score";

const Paths = Schema.toStandardSchemaV1(
  Schema.Struct({ paths: Schema.Array(Schema.String) }),
);

// No TODO left in the files you name.
const noTodoIn = (paths: readonly string[]) =>
  scorer<boolean, Pick<Run, "file">>(
    { id: "acme:noTodo", key: { paths: [...paths] }, schema: Paths },
    (run) => paths.every((p) => !(run.file(p) ?? "").includes("TODO")),
  );

// The median of numeric scores. `stat` never calls this on zero runs.
const median = () =>
  stat<number, number>({ id: "acme:median" }, (scored) => {
    const xs = scored.map((x) => x.value).sort((a, b) => a - b);
    return xs[Math.floor((xs.length - 1) / 2)] ?? scored[0].value;
  });

export default defineEval({
  name: "clean-refactor",
  cases: () => [{ prompt: "Refactor src/a.ts" }],
  trials: 5,
  task: (c) => ({ prompt: c.prompt, workspace: { source: "fixtures/acme" } }),
  score: scores({
    clean: noTodoIn(["src/a.ts"]),
    // `turns` is what the harness reported, or the reason it did not.
    turns: (run, ctx) =>
      run.turns.state === "reported"
        ? run.turns.value
        : ctx.cannotTell(run.turns.why),
  }),
  report: summary({
    clean: over("clean", rate()),
    turns: over("turns", median()),
  }),
  assert: (r) => [
    r.clean.atLeast(1, (v) => v.rate),
    r.turns.atMost(20, (v) => v),
  ],
});
```

Two rules keep your piece honest:

- When a scorer cannot see its fact, return `ctx.cannotTell("why")`. Never
  return `0` or `false` for "I could not look".
- A `stat()` function is never called with zero runs, and a result that holds
  `NaN`, an infinity or `undefined` makes the statistic unmeasured. A report may
  not hold a bare number outside a `Stat`.

### Test your own statistic without a model

`runReport` from `testbud/eval/testing` reduces recorded samples the way the
engine does, so you can test a statistic with no agent run, including what it
does when runs were lost.

```ts
import { runReport } from "testbud/eval/testing";
import type { Sample } from "testbud/eval";
import { median } from "./median.ts"; // the statistic from the recipe above

declare const usage: Sample<unknown, number>["usage"];
const sample = (index: number, value: number): Sample<unknown, number> => ({
  case: {},
  index,
  trial: 0,
  value,
  usage,
});

// The median of 5, 9, 6 is 6.
const ok = runReport(median(), [sample(0, 5), sample(1, 9), sample(2, 6)], []);
if (ok.need() !== 6) throw new Error("median of 5, 9, 6 is 6");

// Over one errored run it is unmeasured, never a number.
const lost = runReport(
  median(),
  [],
  [{ case: {}, index: 0, trial: 0, reason: "errored", why: "rate limit" }],
);
let threw = false;
try {
  lost.need();
} catch {
  threw = true;
}
if (!threw) throw new Error("a median over no scored run must be unmeasured");
```

`need()` returns a statistic's value for a script or a test, and throws when
runs are missing, naming the counts. `need({ missing: 0.1 })` accepts that share
of lost runs. It is for scripts and tests, never for a gate.

### Run an eval from code

`paid_runEval` runs a declared eval from a script instead of the CLI. It spends
the same model calls, so it keeps the `paid_` prefix.

```ts
import { paid_runEval } from "testbud/eval";
import greetFires from "./greet.eval.ts";

export async function lowerBound(): Promise<number> {
  const { report, passed } = await paid_runEval(greetFires, { trials: 5 });
  if (!passed) throw new Error("greet-fires failed its own assert");
  return report.rate.need({ missing: 0.1 }).interval.lo;
}
```

### Write a battery

A battery is the same thing as the files above, returned instead of exported:
an object with `cases`, `task`, `score` and `report`. It reads its options once,
when it is called, and every part closes over that one parsed copy, so spreading
it into `defineEval` and swapping a part cannot reach options nothing checked.
Build the report piece first with the options as its `key` and a `schema`, then
read the parsed options back from `report.meta.key`.

```ts
import { Schema } from "effect";
import { check } from "testbud";
import {
  aggregator,
  type EvalParts,
  type KeyData,
  type Stat,
} from "testbud/eval";
import { passes, rate, type RateValue } from "testbud/eval/score";

type Case = { readonly prompt: string };
type Options = { readonly skill: string; readonly prompts: readonly string[] };

const Opts = Schema.toStandardSchemaV1(
  Schema.Struct({
    skill: Schema.String,
    prompts: Schema.Array(Schema.String).check(Schema.isMinLength(1)),
  }),
);

export function firesOn(
  raw: Options,
): EvalParts<Case, { prompt: string }, boolean, Stat<RateValue>> {
  // Build the report piece first: its schema parses the options right here.
  const report = aggregator<boolean, Stat<RateValue>, Case>(
    { id: "acme:firesOn", key: raw as unknown as KeyData, schema: Opts },
    (samples, info) => rate<Case>()(samples, info),
  );
  const o = report.meta?.key as unknown as Options; // the parsed, frozen copy
  return {
    cases: () => o.prompts.map((prompt) => ({ prompt })),
    task: (c) => ({ prompt: c.prompt }),
    score: passes(check.skill(o.skill)),
    report,
  };
}
```

### What testbud ships in `testbud/eval/score`

| Kind               | Names                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| scorers            | `passes(check)`, `whichSkill()`, `testsPass(fn)`, `judged(rubric)`, `changed()`, `cost()`, `latency()` |
| statistics         | `rate()`, `stats()`, `quantile(q)`, `count()`, `usage()`, `passAtK(k)`, `abDelta(arm, opts)`           |
| combinators        | `scores`, `summary`, `all`, `over`, `where`, `groupBy`, `perCase`, `eachField`, `onCase`, `cross`      |
| statistics helpers | `wilson`, `welch`                                                                                      |

`judged(rubric)` asks a model to grade the run's output against your rubric and
returns 0 to 1. It bills a model call per trial and counts against
`maxCostUsd`. `changed()` lists the paths a run changed in its workspace, and
needs `workspace` in the task.

## The claims in `assert`

`assert` does not compare numbers. It returns **claims**, and the engine judges
them. Inside `assert`, each statistic in the report is a handle with these
methods:

| Claim                                                           | Meaning                                    |
| --------------------------------------------------------------- | ------------------------------------------ |
| `r.x.atLeast(0.6, (v) => v.interval.lo)`                        | the selected number is at least 0.6        |
| `r.x.atMost(60_000, (v) => v)`                                  | the selected number is at most the bar     |
| `r.x.equals("better", (v) => v.verdict)`                        | the selected label equals the expected one |
| `r.a.with(r.b).atMost(1.2, (a, b) => a.mean / b.mean)`          | one claim over two statistics              |
| `r.list.every((item) => item.rate.atLeast(0.8, (v) => v.rate))` | one claim per item of a list or record     |

A selector is a function from the statistic's value to the number or label you
mean. For a statistic whose value is itself a number, the selector may be left
out. `assert` returns one claim or a non-empty list of them. All must hold.

A claim has three outcomes, as in a SQL `WHERE`: true, false, or **unknown**.
Only true passes. A claim is unknown when:

- a statistic it reads is unmeasured, because no run was scored or the
  statistic called `info.cannotTell(why)`;
- a statistic it reads has more lost runs than the eval's `missing` share
  allows, in any case or any arm;
- its selector reads a field the value does not have, or returns anything that
  is not a finite number (for `atLeast` and `atMost`) or a string (for `equals`).

An unknown claim fails the eval and prints the claim with its reason. Handles
are typed, so a key the report does not hold, an index, `.map` and a spread
over a list do not compile. Use `every` for "each". A claim over no item is
unknown, never true. `assert` may not be `async`, and a skipped claim
(`cond ? claim : undefined`) fails.

`r.x.value` and `r.x.kind` throw when read in a gate, with a sentence that says
to use a claim. A bar must be a finite number: `NaN`, an infinity or
`undefined` throws when the claim is built.

## What testbud promises about missing runs

**What testbud promises.** A run that errored, timed out, or left no evidence
for what a statistic reads is never counted as a number by testbud or by any
built-in statistic. By default one such run fails the eval and names the case.
To accept a few, say how many: `missing: 0.05` accepts up to 5% of each case's
planned runs, per field.

```ts
import { defineEval, triggerRate } from "testbud/eval";

export default defineEval({
  ...triggerRate({
    plugin: ".",
    skill: "my-plugin:greet",
    prompts: ["say hi"],
  }),
  name: "greet-fires",
  trials: 20,
  missing: 0.05, // up to 5% of each case's runs may leave no evidence
  assert: (r) => r.rate.atLeast(0.6, (v) => v.interval.lo),
});
```

`missing` is a number with 0 <= `missing` < 1. `NaN` (from `Number(process.env.X)`
when `X` is unset), `1`, `5`, `undefined` and the string `"0.05"` are refused
when the eval is defined. With `trials: 1`, every case is one run, so one
lost run is a share of 1 and exceeds any `missing` below 1.

What this covers, concretely:

- an adapter that cannot observe skill firing reads as **unmeasured**, never
  "0% fired";
- a harness that reports no cost makes a run cannot-tell for `cost()`, never
  a run that cost $0;
- a rate over fewer than two runs has no standard deviation, and a pass@k over a
  case with fewer than k runs is unmeasured;
- a score that is `NaN`, an infinity, `undefined` or the wrong type turns the
  run into an errored one.

**What it cannot promise.** If your own code turns "nothing" into a number, for
example a statistic that returns `0` for an empty list or a gate that reads
`v.k ? x / v.k : 0`, testbud sees a number and judges it. That is the same line
Jest draws: `expect(x || 0).toBe(0)` passes when `x` is missing. Return
`ctx.cannotTell("why")` from a scorer or `info.cannotTell("why")` from a
statistic instead, and let a gate's selector return the value as it is.

What stays on testbud's side of the line is whatever it can see without reading
your intent: a selector that returns `NaN` or a non-number is unknown, a bar that
is not a finite number throws, and an absent report key, an empty list or a
skipped claim fails the gate.

## What is possible and what is not

| Status       | Means                                                                      |
| ------------ | -------------------------------------------------------------------------- |
| built in     | one battery or one piece; nothing to write                                 |
| you write it | a few lines of your own scorer, statistic or claim, with the public pieces |
| not possible | no API does it; the reason is in the row                                   |

### Possible, built in

- How often a skill fires: recall, false-positive rate, precision, per prompt (`triggerRate`).
- Which sibling skill takes another skill's prompts (`selectionMatrix`).
- An A/B of a change with a verdict that is `better`, `worse` or `no-signal`,
  beyond noise, with each arm's cost and duration (`abTest`).
- Whether a skill fired, a tool was called, a file was written or the output
  matched, as a boolean per run (`passes(check.skill | check.tool | check.writes | check.output)`).
- Whether the task was solved, by the repository's own tests, run after the
  agent stops, with tests the agent never saw (`testsPass`, `hidden`).
- Which files the agent changed in a workspace (`changed`).
- A model-graded score against your rubric (`judged`).
- Cost, latency, a quantile of either, and the whole eval's spend (`cost`, `latency`, `quantile`, `usage`).
- pass@k, and a rate per case (`passAtK`, `perCase`).
- Several scores on one run, and a gate over all of them (`scores`, `summary`, `all`).

### Possible, you write it

- Your own scorer for any fact in the run's output, tool calls, files or turns.
- Your own statistic, built with `stat()`, and tested with `runReport`.
- Your own battery, as a function that returns `cases`, `task`, `score` and `report`.
- Your own gate: any claim over one or several statistics, including a ratio of two.
- Your tests run after the trial, with `run.sh`, inside the trial's sandbox.
- An eval started from a script (`paid_runEval`).

### Not possible

| I want to…                                                        | Why not                                                                                                                                 |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| gate "this did not get worse" at a small `trials`                 | there is no negation of a claim and no non-inferiority margin; gate `equals("better", ...)` or an `atMost` on a cost                    |
| read a statistic as a plain number inside `assert`                | a claim reads it and the engine judges it; `need()` is for scripts and tests                                                            |
| put a bare number in a report outside a `Stat`                    | a report may hold strings, lists, records and statistics; a number must be a `stat()` so it carries its coverage                        |
| accept a lost run when `trials: 1`                                | every case is one run, so a lost run is a share of 1; raise `trials`                                                                    |
| pass your own agent-driver function into an eval                  | the runner starts the harness's own agent, confined, or refuses with the reason; the opt-out is the eval's `sandbox` field, per harness |
| measure whether a skill fires on a harness that cannot see firing | the eval reads as not applicable before any run, or unmeasured, never as 0% (Codex firing is inferred)                                  |
| use `check.delivered` or `check.received` in an eval              | an eval run does not record what a hook delivered or received, so the types refuse them in `score`                                      |
| a multi-step task where trial 2 starts from what trial 1 left     | every trial starts from a fresh copy of its project or workspace                                                                        |
| see writes outside the run's folder                               | the sandbox blocks the write and does not report it, so there is nothing to observe                                                     |
| see network requests the agent tried                              | the sandbox lets a run reach only the model hosts and does not record what it refused                                                   |
| list processes the agent left running                             | nothing records them; `env: { kind: "docker" }` ends every one before scoring, and on macOS one may otherwise outlive its trial         |
| trust a number your own code invented                             | testbud judges the number it is given; see [the boundary](#what-testbud-promises-about-missing-runs)                                    |

A skill id in `check.skill`, `triggerRate` or `selectionMatrix` is held to the
project's skills at edit time only after `npx testbud generate types` has run.
Before that it is a plain `string`, `testbud eval` prints one line saying so, and
the engine's plan check refuses an id that names no loaded skill before any run.

## Locks and `--check`

Real-model evals run on your machine, never in CI. The **lock** is how CI still
catches a stale result: a small committed file in `.testbud/eval-locks/` that
`testbud eval --check` verifies with no model and no key. An unnamed eval writes
no lock and says so, so give every eval a `name`.

```bash
npx testbud eval --update   # your machine: run the eval, record the lock
npx testbud eval --check    # CI: re-hash the inputs, replay the gate
```

What the lock records and what `--check` recomputes:

| Recorded                                         | Goes stale when                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| the **plan**: every case × trial request, hashed | a case, the `task`, `trials`, the model or a plugin's content changes |
| the **spec**: each piece's id and `key`          | you swap a piece or change an option that enters a piece's `key`      |
| the **code** the eval reaches                    | a module the eval imports, or a file its code reads, changes          |
| the recorded **samples**                         | never by themselves: they are the replay's data                       |

`--check` replays your `assert` against the recorded results, and `--update`
re-runs your `report` on the recorded samples as a determinism check, so both
must be pure. So **changing a bar in `assert` is a valid replay with no model
call**, while changing a case, a prompt, a skill or a
scorer's options is stale and needs `--update`. Put an option your piece computes
into its `key`, so a change to it reaches the lock.

The lock proves your saved numbers match your current inputs, not that they
reflect today's model. Re-run `--update` when you want fresh numbers. What the
lock tracks besides the eval file, what it cannot see and how CI runs it:
[Keep eval results fresh in CI](harness-testing.md#keep-eval-results-fresh-in-ci-the-lock).
