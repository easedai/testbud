/**
 * "Cannot tell": a scorer, a projection or a statistic saw no evidence for
 * what it was asked. It is a tagged value, not a number, so it can never be
 * averaged in: the engine moves the run it belongs to into `dropped`, and a
 * statistic that returns it reads as unmeasured.
 *
 * Pure.
 */

/**
 * No evidence, and why. Made through a context (`ctx.cannotTell(why)`).
 *
 * @public
 */
export interface CannotTell {
  readonly "~cannotTell": true;
  readonly why: string;
}

/**
 * A score, or "cannot tell".
 *
 * @public
 */
export type Scored<V> = V | CannotTell;

/** The tag for `why`. Frozen: a reader cannot turn it into evidence. */
export const cannotTell = (why: string): CannotTell =>
  Object.freeze({ "~cannotTell": true, why });

/** Whether `x` is the tag (from this copy of the package or another). */
export const isCannotTell = (x: unknown): x is CannotTell =>
  typeof x === "object" &&
  x !== null &&
  Reflect.get(x, "~cannotTell") === true &&
  typeof Reflect.get(x, "why") === "string";
