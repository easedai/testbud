/**
 * The gate's TYPES: what `assert` receives and returns. A key the report does
 * not hold, a label, an index or `.map` has no syntax on the view; a gate that
 * returns `undefined`, an empty list or a list built with `.map` does not
 * compile. JavaScript callers meet the same rules at run time (`gate.ts`).
 *
 * Types only.
 */
import type { Claim } from "./claim.js";
import type { GateList } from "./gate.js";
import type { Stat } from "./stat.js";

/** How deep the type guards look; past it the run-time checks decide. */
export type GuardDepth = 8;

/** Does a report value hold a Stat anywhere? Only such a value is on the view. */
type HoldsStat<X, D extends readonly 0[] = []> = D["length"] extends GuardDepth
  ? false
  : X extends Stat<unknown>
    ? true
    : X extends string | number | boolean | null | undefined
      ? false
      : X extends readonly (infer E)[]
        ? HoldsStat<E, [...D, 0]>
        : X extends object
          ? true extends {
              [K in keyof X]-?: HoldsStat<X[K], [...D, 0]>;
            }[keyof X]
            ? true
            : false
          : false;

/** The Stat-bearing keys; an optional one (`?:`, `Partial`) is read without its `undefined`. */
type StatKeys<R> = {
  [K in keyof R]-?: HoldsStat<Exclude<R[K], undefined>> extends true
    ? K
    : never;
}[keyof R];

/** A record on the view: its Stat-bearing keys, plus `every`. */
export type GateRecordView<R> = {
  readonly [K in StatKeys<R> as K extends "every" ? never : K]: GateView<R[K]>;
} & {
  /** A claim over each field that holds a statistic; over none it is UNKNOWN. */
  every(f: (field: GateView<R[StatKeys<R>]>) => Claim): Claim;
};

/** What `assert` receives: the report as typed handles and nothing else. */
export type GateView<R> =
  R extends Stat<unknown>
    ? R
    : R extends readonly (infer E)[]
      ? GateList<GateView<E>>
      : R extends object
        ? GateRecordView<R>
        : never;

/**
 * What `assert` returns: one claim, or a NON-EMPTY list of them.
 *
 * @public
 */
export type Claims = Claim | readonly [Claim, ...Claim[]];
