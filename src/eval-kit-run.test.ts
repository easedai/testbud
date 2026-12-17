/**
 * Tests for `src/eval-kit-run.ts`: how a six-concept outcome reads as a run's,
 * the checks it counts, and the line that says a cost cap was not held.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { billOf } from "./core/eval-kit/bill.js";
import { paidUsage } from "./core/eval-kit/fake-run.test-support.js";
import { unreported } from "./core/reported.js";
import { budgetWarning, kitVerdict } from "./eval-kit-run.js";
import { exitCodeOf, INCOMPLETE_EXIT_CODE } from "./eval-outcome.js";

test("a six-concept outcome counts each claim its gate judged as a check", () => {
  const bill = billOf([paidUsage(1)]);
  const checks = [
    kitVerdict({ kind: "passed", bill, claims: 2, report: {} }, "x"),
    kitVerdict({ kind: "failed", why: "f", bill, claims: 3 }, "x"),
    kitVerdict({ kind: "measured", bill, report: {} }, "x"),
    kitVerdict({ kind: "incomplete", why: "lost", bill }, "x"),
  ].map((v) => v.checks);
  // Guards: a gated pass reads as checks made; no gate or no report makes none.
  assert.deepEqual(checks, [2, 3, 0, 0]);
});

test("budgetWarning: a cap over runs that reported no cost says so, once", () => {
  const silent = billOf([
    { ...paidUsage(0), costUsd: unreported("h", "no cost") },
  ]);
  const ran = { kind: "passed", bill: silent, claims: 1, report: {} } as const;
  // Guards: a cap the runner could not hold is loud, never silent.
  assert.equal(budgetWarning(1, ran).length, 1);
  assert.deepEqual(budgetWarning(undefined, ran), []);
  assert.deepEqual(budgetWarning(1, { ...ran, replayed: true }), []);
  const paid = { ...ran, bill: billOf([paidUsage(0.5)]) };
  assert.deepEqual(budgetWarning(1, paid), []);
});

test("an incomplete eval reads as its own outcome and exit code, never as a failed claim", () => {
  const bill = billOf([paidUsage(1)]);
  const lost = kitVerdict({ kind: "incomplete", why: "lost", bill }, "x");
  const failed = kitVerdict({ kind: "failed", why: "f", bill, claims: 1 }, "x");
  // Guards: "the evidence is missing" and "the claim is false" stay apart for a caller and for CI (#1268).
  assert.equal(lost.outcome.kind, "incomplete");
  assert.equal(exitCodeOf(lost.outcome), INCOMPLETE_EXIT_CODE);
  assert.notEqual(exitCodeOf(lost.outcome), exitCodeOf(failed.outcome));
  assert.notEqual(
    INCOMPLETE_EXIT_CODE,
    exitCodeOf({ kind: "passed", report: {} }),
  );
});
