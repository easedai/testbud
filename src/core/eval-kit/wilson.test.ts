/**
 * The Wilson interval with its domain enforced: over no run, a fractional
 * count, k outside 0..n or an alpha outside (0, 1), it refuses.
 */
import { describe, expect, it } from "vitest";
import { wilsonBounds } from "./wilson.js";

describe("wilsonBounds", () => {
  it("answers inside its domain", () => {
    const i = wilsonBounds(9, 10);
    // Guards: the interval brackets the observed rate.
    expect(i.lo < 0.9 && 0.9 < i.hi).toBe(true);
  });

  it("matches the closed form for 0 of 10 at 95%", () => {
    const i = wilsonBounds(0, 10);
    // Guards: the interval is the Wilson formula, not a rescaled stand-in.
    expect([i.lo, Math.round(i.hi * 1e4) / 1e4, i.k, i.n]).toEqual([
      0, 0.2775, 0, 10,
    ]);
  });

  it("refuses an interval over no run", () => {
    // Guards: [0, 1] over n = 0 would read as a measurement of nothing.
    expect(() => wilsonBounds(0, 0)).toThrow(RangeError);
  });

  it("refuses counts that are not whole or out of range, and a bad alpha", () => {
    // Guards: a wrong input is refused, never answered.
    expect(
      [
        [1.5, 3, 0.05],
        [4, 3, 0.05],
        [-1, 3, 0.05],
        [1, 3, 0],
        [1, 3, Number.NaN],
        [1, 2.5, 0.05],
        [1, 3, 1],
      ].map(([k = 0, n = 0, a = 0]) => {
        try {
          wilsonBounds(k, n, a);
          return false;
        } catch (e) {
          return e instanceof RangeError;
        }
      }),
    ).toEqual([true, true, true, true, true, true, true]);
  });
});
