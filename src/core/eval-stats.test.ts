/**
 * Tests for the eval kit's tests (src/core/eval-stats.ts): `wilson` and
 * `welch` refuse an input with no evidence instead of inventing a number.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { welch, wilson } from "./eval-stats.js";

test("wilson refuses n = 0, k > n, a fraction, a negative count and an alpha outside (0, 1)", () => {
  // Guards: V-wilson, an interval over no run was [0, 1].
  for (const [k, n] of [
    [0, 0],
    [3, 2],
    [0.5, 2],
    [-1, 2],
    [1, 2.5],
  ] as const)
    assert.throws(() => wilson(k, n), RangeError, `k=${k} n=${n}`);
  for (const a of [0, 1, Number.NaN, 1.5])
    assert.throws(() => wilson(1, 2, a), RangeError);
});

test("wilson matches the closed form for 0 of 10 at 95%", () => {
  const i = wilson(0, 10);
  assert.equal(i.lo, 0);
  assert.ok(Math.abs(i.hi - 0.2775) < 1e-3);
  assert.deepEqual([i.k, i.n], [0, 10]);
});

test("welch refuses fewer than 2 values on a side and a non-finite value", () => {
  // Guards: A9, one value per side gave se = 0 and a "significant" verdict.
  assert.throws(() => welch([0.49], [0.5, 0.5]), /at least 2 values/);
  assert.throws(() => welch([0.5, 0.5], [0.49]), /at least 2 values/);
  assert.throws(() => welch([1, Number.NaN], [1, 2]), /finite/);
});

test("welch: a clear difference is significant, noise is not, identical constants are p = 1", () => {
  assert.ok(welch([10, 11, 10, 11, 10], [1, 2, 1, 2, 1]).pValue < 0.001);
  assert.ok(welch([1, 2, 3], [1.5, 2.5, 2]).pValue > 0.5);
  assert.deepEqual(welch([2, 2], [2, 2]), { delta: 0, pValue: 1 });
  assert.equal(welch([3, 3], [2, 2]).pValue, 0);
  assert.equal(welch([3, 3], [2, 2]).delta, 1);
});
