/**
 * Tests for `welch` (./welch.ts): it refuses an input with no evidence
 * instead of inventing a number.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { welch } from "./welch.js";

test("welch refuses fewer than 2 values on a side and a non-finite value", () => {
  // Guards: A9, one value per side gave se = 0 and a "significant" verdict.
  assert.throws(() => welch([0.49], [0.5, 0.5]), /at least 2 values/);
  assert.throws(() => welch([0.5, 0.5], [0.49]), /at least 2 values/);
  assert.throws(() => welch([1, Number.NaN], [1, 2]), /finite/);
});

test("welch: a clear difference is significant, noise is not", () => {
  assert.ok(welch([10, 11, 10, 11, 10], [1, 2, 1, 2, 1]).pValue < 0.001);
  assert.ok(welch([1, 2, 3], [1.5, 2.5, 2]).pValue > 0.5);
});

test("welch refuses two sides with no variance instead of inventing a p-value", () => {
  // Guards: 3,3 against 4,4 gave pValue 0, so abDelta said "better" on two runs.
  assert.throws(() => welch([3, 3], [4, 4]), /variance/);
  assert.throws(() => welch([2, 2], [2, 2]), /variance/);
  // One side with spread is enough for a test.
  assert.ok(welch([3, 3], [4, 5]).pValue > 0);
});
