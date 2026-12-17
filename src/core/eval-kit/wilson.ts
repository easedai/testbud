/**
 * `wilson(k, n, alpha)` with its domain enforced: an interval over no run, a
 * count that is not a whole number, `k` outside 0..n and an alpha outside
 * (0, 1) are refused, never answered. Over n = 0 the bare formula returns
 * [0, 1], an interval that reads as a measurement of nothing.
 */
import { wilson, type Interval } from "../evidence.js";

/**
 * The Wilson score interval for `k` successes in `n >= 1` runs at confidence
 * 1 - alpha. Refuses n = 0, k outside 0..n, a fraction and an alpha outside
 * (0, 1).
 *
 * @param k - successes, a whole number 0 <= k <= n
 * @param n - runs, a whole number >= 1
 * @param alpha - 1 - confidence, in (0, 1); 0.05 by default
 *
 * @public
 */
export function wilsonBounds(k: number, n: number, alpha = 0.05): Interval {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(k) || k < 0 || k > n)
    throw new RangeError(
      `wilson(k, n) takes whole counts 0 <= k <= n with n >= 1, got k=${String(k)}, n=${String(n)}: a rate over no run has no interval`,
    );
  if (!(alpha > 0 && alpha < 1))
    throw new RangeError(
      `wilson(k, n, alpha) takes 0 < alpha < 1, got ${String(alpha)}`,
    );
  return wilson(k, n, alpha);
}
