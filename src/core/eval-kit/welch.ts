/**
 * `welch` (two means) with its inputs PARSED; public on `testbud/eval/score`
 * beside `wilson` (`./wilson.ts`), so a user's statistic has exactly what a
 * built-in has.
 *
 * WHY IT REFUSES INSTEAD OF RETURNING: over one value per side se = 0, t is
 * infinite and the verdict reads "significant": a number invented from
 * missing evidence, so it is a `RangeError`; the caller (a `stat()`) turns
 * "not enough runs" into "cannot tell" before it calls it. Two sides that
 * each repeat one value (3,3 against 4,4) are the same case at any n: se = 0,
 * so a p-value of 0 (or 1) would be invented too, and it is refused the same
 * way.
 *
 * Pure.
 */
import { tPValueTwoSided } from "../t-distribution.js";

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
 * its two-sided p-value. Refuses fewer than 2 values on a side, a value that
 * is not finite, or two sides with no variance between them.
 *
 * @param a - one side's values
 * @param b - the other side's values
 *
 * @public
 */
export function welch(
  a: readonly number[],
  b: readonly number[],
): { readonly delta: number; readonly pValue: number } {
  checkSide(a, b);
  checkSide(b, a);
  const [ma, mb] = [mean(a), mean(b)];
  const [va, vb] = [variance(a, ma) / a.length, variance(b, mb) / b.length];
  if (va + vb === 0)
    throw new RangeError(
      "welch() needs variance on at least one side: every value on each side is the same, so there is no noise to test the difference against",
    );
  const delta = ma - mb;
  const df =
    (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  return { delta, pValue: tPValueTwoSided(delta / Math.sqrt(va + vb), df) };
}
