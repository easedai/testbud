/**
 * Tests for the built-in statistics (src/core/eval-statistics.ts): missing
 * evidence never becomes a number. An empty set or a wrong-typed value is
 * "cannot tell" (an unmeasured Stat whose `need()` throws), never 0.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { runReport } from "./eval-run-report.js";
import {
  errored,
  runs,
  times,
  untyped,
  usageOf,
} from "./eval-kit.test-support.js";
import { rate, usage } from "./eval-statistics.js";
import type { Stat } from "./eval-kit-types.js";

const json = (s: Stat<unknown>): Readonly<Record<string, unknown>> =>
  s.toJSON();

// ---------------------------------------------------------------- rate

test("rate: k of n with its Wilson interval", () => {
  const r = runReport(rate(), runs({}, [true, true, false, true]), []);
  const v = r.need();
  assert.deepEqual([v.rate, v.k, v.n], [0.75, 3, 4]);
  assert.ok(v.interval.lo < 0.75 && v.interval.hi > 0.75);
});

test("rate over no scored run is unmeasured, never 0", () => {
  const r = runReport(rate(), [], [errored({}, 0), errored({}, 1)]);
  assert.equal(json(r).state, "unmeasured");
  assert.throws(() => r.need(), /unmeasured/);
});

test("rate over null scores is unmeasured: a null is not a miss (B3b)", () => {
  const r = runReport(rate(), runs({}, times(10, untyped(null))), []);
  assert.equal(json(r).state, "unmeasured");
  assert.equal(r.coverage.cannotTell, 10);
  assert.throws(() => r.need(), /not a boolean/);
});

test("rate: one null in ten is one lost run, accepted by name inside the share (C-null-tolerated)", () => {
  const r = runReport(rate(), runs({}, [...times(9, true), untyped(null)]), []);
  assert.throws(() => r.need(), /no evidence for 1 of 10/);
  assert.equal(r.need({ missing: 0.1 }).rate, 1);
});

test("rate: a string or a number is not a boolean", () => {
  const r = runReport(
    rate(),
    runs<unknown, boolean>({}, untyped(["yes", 1])),
    [],
  );
  assert.equal(r.coverage.cannotTell, 2);
});

// ---------------------------------------------------------------- usage

test("usage: mean cost over the SCORED runs; errored runs never average in as zeros (V-bill-mean)", () => {
  const u = runReport(usage(), runs({}, times(9, true), { u: usageOf(0.55) }), [
    errored({}, 9),
  ]);
  assert.ok(Math.abs(u.cost.need({ missing: 0.1 }).mean - 0.55) < 1e-9);
  assert.equal(u.cost.coverage.errored, 1);
  assert.equal(u.duration.need({ missing: 0.1 }).n, 9);
});

test("usage over no scored run: both statistics unmeasured (V-bill-none)", () => {
  const u = runReport(usage(), [], [errored({}, 0)]);
  assert.equal(json(u.cost).state, "unmeasured");
  assert.equal(json(u.duration).state, "unmeasured");
});

test("usage: a run with no reported cost is a cannot-tell run of cost only, never $0 (B4)", () => {
  const u = runReport(
    usage(),
    runs({}, times(4, true), { u: usageOf(undefined, 2000) }),
    [],
  );
  assert.equal(json(u.cost).state, "unmeasured");
  assert.equal(u.cost.coverage.cannotTell, 4);
  assert.deepEqual(u.duration.need(), { mean: 2000, n: 4 });
});
