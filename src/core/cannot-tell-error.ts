/**
 * `CannotTellError`, in core and in a module of its own: a producer of
 * "cannot tell" (the judge, a hook's undecided answer) throws it without
 * importing the check vocabulary (`check.ts` imports `judge.ts`, so the class
 * there would make a value import cycle), and a core runner tells it apart
 * from any other throw: a lost run, never a broken scorer. `check.ts`
 * re-exports it, so every existing import keeps resolving.
 */
import type { CheckResult } from "./check-result.js";

/** The registered symbol every copy of testbud brands a `CannotTellError` with. */
const CANNOT_TELL: unique symbol = Symbol.for("testbud.CannotTellError");

/**
 * A check could not tell: the run carries no evidence for the fact it reads.
 * Thrown by every matcher and by `assertChecks`, so neither `.toPass` nor
 * `.not.toPass` turns "cannot tell" into a green test.
 *
 * @public
 */
export class CannotTellError extends Error {
  /**
   * The brand `instanceof CannotTellError` reads: a registered symbol, so an
   * error thrown by a second copy of testbud (its ES module and CommonJS doors
   * loaded side by side, or two installed versions) is still "cannot tell",
   * never a broken scorer.
   */
  readonly [CANNOT_TELL] = true as const;
  constructor(readonly results: readonly CheckResult[]) {
    super(`cannot tell: ${results.map((r) => r.message).join("; ")}`);
    this.name = "CannotTellError";
  }
  /** True for an error carrying the brand, whichever copy of testbud made it. */
  static [Symbol.hasInstance](value: unknown): boolean {
    return (
      typeof value === "object" &&
      value !== null &&
      Reflect.get(value, CANNOT_TELL) === true
    );
  }
}

/**
 * Why a {@link CannotTellError} could not tell: its unknown results' `why`s,
 * joined, or its message when it carries none.
 */
export function cannotTellWhy(e: Readonly<CannotTellError>): string {
  const whys = e.results.flatMap((r) =>
    r.verdict === "unknown" ? [r.why] : [],
  );
  return whys.length > 0 ? whys.join("; ") : e.message;
}
