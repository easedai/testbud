/**
 * Tests for the author test kit (src/core/eval-run-report.ts): the report
 * rule at run time and the bill counted from the samples' own usage.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { aggregator } from "./eval-kit.js";
import { stat } from "./eval-stat.js";
import { field } from "./eval-kit.test-support.js";
import { billOf, runReport } from "./eval-run-report.js";
import type { EvalUsage } from "./eval-kit-types.js";

const reported: EvalUsage = {
  costUsd: { state: "reported", value: 0.25 },
  durationMs: 100,
  tokens: { state: "reported", value: { input: 3, output: 4 } },
};
const silent: EvalUsage = {
  costUsd: { state: "unreported", why: "no result event" },
  durationMs: 50,
  tokens: { state: "unreported", why: "no result event" },
};

test("a bare number or boolean in a report is refused, naming its path", () => {
  const bare = aggregator<number, { rate: number }>({ id: "me:bare" }, (s) => ({
    rate: s.scored.length,
  }));
  assert.throws(
    () =>
      runReport(
        bare,
        [{ case: {}, index: 0, trial: 0, value: 1, usage: reported }],
        [],
      ),
    /report.rate is a number outside a Stat/,
  );
  const flag = aggregator<number, { ok: boolean[] }>({ id: "me:flag" }, () => ({
    ok: [true],
  }));
  assert.throws(
    () => runReport(flag, [], []),
    /report.ok\[\] is a number outside a Stat/,
  );
});

test("a Stat, a label and the engine's bill pass the report rule", () => {
  const n = stat<number, number>({ id: "t:n" }, (s) => s.length);
  const r = runReport(
    aggregator<number, object>({ id: "me:ok" }, (s, info) => ({
      n: n(s, info),
      label: "x",
      bill: info.usage,
    })),
    [{ case: {}, index: 0, trial: 0, value: 1, usage: reported }],
    [],
  );
  assert.ok(r);
});

test("the bill totals only what was reported and counts the rest; a dropped run reported nothing", () => {
  const b = billOf([reported, silent, undefined]);
  assert.equal(b.runs, 3);
  assert.equal(b.totalCostUsd, 0.25);
  assert.equal(b.costUnreportedRuns, 2);
  assert.equal(b.tokensUnreportedRuns, 2);
  assert.equal(b.totalDurationMs, 150);
  assert.equal(b.totalInputTokens, 3);
  assert.equal(b.totalOutputTokens, 4);
});

test("runReport hands the aggregator the bill of its samples and drops", () => {
  let seen: unknown;
  const spy = aggregator<number, string>({ id: "me:spy" }, (_s, info) => {
    seen = info.usage;
    return "x";
  });
  runReport(
    spy,
    [{ case: {}, index: 0, trial: 0, value: 1, usage: silent }],
    [{ case: {}, index: 1, trial: 0, reason: "errored", why: "x" }],
  );
  assert.equal(field(seen, "costUnreportedRuns"), 2);
});
