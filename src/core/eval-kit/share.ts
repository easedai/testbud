/**
 * A share of planned runs (`missing`, `excluded`): a finite number,
 * 0 <= x < 1, parsed once where the author writes it. Compared raw, a NaN
 * share made `lost / planned > share` false and switched the check off.
 *
 * Pure.
 */
import * as Schema from "effect/Schema";

/** The schema of a share. */
export const Share = Schema.Finite.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThan(1),
);

const shown = (x: unknown): string =>
  typeof x === "string" ? JSON.stringify(x) : String(x);

/** `x` as a share named `name`, or a RangeError that says how to write it. */
export function parseShare(name: string, x: unknown): number {
  const r = Schema.decodeUnknownExit(Share)(x);
  if (r._tag === "Success") return r.value;
  throw new RangeError(
    `${name} takes a share of planned runs, a number 0 <= ${name} < 1, got ${shown(x)} (write it as a literal, 0.05, or leave the key out for 0)`,
  );
}

/**
 * Why a share accepts no lost run at all, or undefined. One lost run is
 * 1/trials of its case, so a smaller share reads as a tolerance and is none.
 */
export function inertWhy(share: number, trials: number): string | undefined {
  if (share <= 0 || share * trials >= 1) return undefined;
  return `missing: ${String(share)} accepts no lost run at trials: ${String(trials)} (one lost run is ${(1 / trials).toFixed(2)} of its case): raise trials to ${String(Math.ceil(1 / share))}, or leave missing out`;
}
