/**
 * `welch` (two means) with its inputs PARSED; public on `testbud/eval/score`
 * beside `wilson` (`./wilson.ts`), so a user's statistic has exactly what a
 * built-in has.
 *
 * WHY IT REFUSES INSTEAD OF RETURNING: over one value per side se = 0, t is
 * infinite and the verdict reads "significant": a number invented from
 * missing evidence, so it is a `RangeError`; the caller (a `stat()`) turns
 * "not enough runs" into "cannot tell" before it calls it.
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
