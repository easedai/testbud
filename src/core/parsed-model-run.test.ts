/**
 * `reportedModelRun`: a parser's result in either spelling the port accepts
 * becomes one `ReportedModelRun`, the earlier spelling keeping its meaning.
 */
import { expect, test } from "vitest";

import type { EvalUsage, ParsedModelRun } from "./eval-driver.js";
import { reportedModelRun } from "./parsed-model-run.js";
import { reported, unreported } from "./reported.js";

const rest: Omit<ParsedModelRun, "turns" | "usage"> = {
  output: "out",
  toolCalls: [],
  hooks: { observable: true, declared: [], fired: [] },
  subagents: [],
  replies: { observable: true, items: [] },
};

const numbers: EvalUsage = {
  costUsd: 0,
  durationMs: 5,
  inputTokens: 1,
  outputTokens: 2,
  cacheCreationTokens: 3,
  cacheReadTokens: 4,
};

const facts = {
  costUsd: reported(0.5),
  tokens: unreported<{ input: number; output: number }>("h", "none"),
  cacheTokens: reported({ creation: 0, read: 0 }),
};

test("the earlier spelling: numbers are reported, `costObserved: false` is an unreported cost", () => {
  const observed = reportedModelRun({ ...rest, turns: 2, usage: numbers }, "h");
  // Guards: a plain number of turns and an observed cost of 0 are reported, as the earlier port meant.
  expect(observed.turns).toEqual(reported(2));
  expect(observed.usage).toEqual({
    costUsd: reported(0),
    tokens: reported({ input: 1, output: 2 }),
    cacheTokens: reported({ creation: 3, read: 4 }),
  });
  const blind = reportedModelRun(
    { ...rest, turns: 2, usage: numbers, costObserved: false },
    "h",
  );
  // Guards (P0): an unobserved cost never reads as $0 spent.
  expect(blind.usage.costUsd.state).toBe("unreported");
  expect(blind.usage.costUsd).toMatchObject({ harness: "h" });
  // Guards: the old flag does not leak into the normalised run.
  expect("costObserved" in blind).toBe(false);
});

test("the `Reported` spelling passes through, `costObserved: false` still unreporting the cost", () => {
  const turns = unreported<number>("h", "no turn event");
  const run: ParsedModelRun = { ...rest, turns, usage: facts };
  // Guards: a run already in `Reported` form is unchanged.
  expect(reportedModelRun(run, "h")).toEqual(run);
  const blind = reportedModelRun({ ...run, costObserved: false }, "h");
  // Guards: `costObserved: false` means the cost was not written, in either spelling.
  expect(blind.usage.costUsd.state).toBe("unreported");
  expect(blind.usage.cacheTokens).toEqual(facts.cacheTokens);
});

test("each field is read by its own tag: a JavaScript adapter's partial usage", () => {
  // A JavaScript adapter is not held to the type: it reports what it has.
  const partial: unknown = { costUsd: 0.5, durationMs: 10 };
  const run = reportedModelRun(
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the shape a JavaScript caller hands in, which the type refuses.
    { ...rest, turns: 1, usage: partial as EvalUsage },
    "h",
  );
  // Guards (P0): a cost the parser gave is reported, and a count it left out is
  // unreported, never an object passed through as if it were a fact.
  expect(run.usage.costUsd).toEqual(reported(0.5));
  expect(run.usage.tokens.state).toBe("unreported");
  expect(run.usage.cacheTokens.state).toBe("unreported");
  expect(
    run.usage.costUsd.state === "reported" && run.usage.costUsd.value * 2,
  ).toBe(1);
});

test("the two spellings mix field by field", () => {
  const mixed: unknown = {
    costUsd: reported(0.5),
    inputTokens: 1,
    outputTokens: 2,
  };
  const run = reportedModelRun(
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a mix neither declared spelling allows.
    { ...rest, turns: 1, usage: mixed as EvalUsage },
    "h",
  );
  // Guards: a `Reported` cost beside plain token counts reads both.
  expect(run.usage.costUsd).toEqual(reported(0.5));
  expect(run.usage.tokens).toEqual(reported({ input: 1, output: 2 }));
});
