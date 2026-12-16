/**
 * The two tests a statistic needs, with their inputs PARSED: `wilson` (a
 * rate's interval) and `welch` (two means). Public on `testbud/eval/score`,
 * so a user's statistic has exactly what a built-in has.
 *
 * WHY THEY REFUSE INSTEAD OF RETURNING: a Wilson interval over n = 0 used to
 * be [0, 1], an interval over no evidence, and a Welch test over one value per
 * side had se = 0, an infinite t and a "significant" verdict. Both are a
 * number invented from missing evidence, so both are a `RangeError`; the
 * caller (a `stat()`) turns "not enough runs" into "cannot tell" before it
 * calls them.
 *
 * Pure.
 */
import { wilson as wilsonInterval } from "./evidence.js";
import { tPValueTwoSided } from "./t-distribution.js";
import type { Interval } from "./eval-kit-types.js";

const isCount = (x: number): boolean => Number.isInteger(x) && x >= 0;

/**
 * The Wilson score interval for `k` successes in `n ≥ 1` runs at confidence
 * 1 − alpha. Refuses n = 0, k outside 0..n, a fraction and an alpha outside
 * (0, 1).
 *
 * @param k - successes, a whole number 0 ≤ k ≤ n
 * @param n - runs, a whole number ≥ 1
 * @param alpha - 1 − confidence, in (0, 1); 0.05 by default
 *
 * @beta
 */
export function wilson(k: number, n: number, alpha = 0.05): Interval {
  if (!isCount(n) || n < 1 || !isCount(k) || k > n)
    throw new RangeError(
      `wilson(k, n) takes whole counts 0 <= k <= n with n >= 1, got k=${k}, n=${n}: a rate over no run has no interval`,
    );
  if (!(alpha > 0 && alpha < 1))
    throw new RangeError(
      `wilson(k, n, alpha) takes 0 < alpha < 1, got ${alpha}`,
    );
  return wilsonInterval(k, n, alpha);
}

const mean = (x: readonly number[]): number =>
  x.reduce((s, v) => s + v, 0) / x.length;
const variance = (x: readonly number[], m: number): number =>
  x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1);

function checkSide(x: readonly number[], other: readonly number[]): void {
  if (x.length < 2 || other.length < 2)
    throw new RangeError(
      `welch() needs at least 2 values on each side for a variance, got ${x.length} and ${other.length}`,
    );
  if (!x.every(Number.isFinite))
    throw new RangeError("welch() takes finite numbers only");
}

/**
 * Welch's unequal-variance t-test: the difference of the means (`a − b`) and
 * its two-sided p-value. Refuses fewer than 2 values on a side or a value that
 * is not finite.
 *
 * @param a - one side's values
 * @param b - the other side's values
 *
 * @beta
 */
export function welch(
  a: readonly number[],
  b: readonly number[],
): { readonly delta: number; readonly pValue: number } {
  checkSide(a, b);
  checkSide(b, a);
  const [ma, mb] = [mean(a), mean(b)];
  const [va, vb] = [variance(a, ma) / a.length, variance(b, mb) / b.length];
  const delta = ma - mb;
  if (va + vb === 0) return { delta, pValue: delta === 0 ? 1 : 0 };
  const df =
    (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  return { delta, pValue: tPValueTwoSided(delta / Math.sqrt(va + vb), df) };
}
