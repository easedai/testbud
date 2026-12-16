/**
 * How a run of one eval description ended, and the exit code each ending
 * gives. `./eval-run.ts` produces it; `testbud eval` and `paid_runEval` read
 * it.
 */
import {
  UNANSWERED_STUB_EXIT_CODE,
  UNANSWERED_STUB_VERB_EXIT,
  type AnyReport,
} from "./eval-entry.js";

/**
 * How a run of one eval description ended. Every way it can end is a variant, so
 * a caller cannot read "no report" as "passed": `skipped` and `refused` carry
 * their reason, `failed` its exit code, and `measured` is a run whose
 * description declares no `assert` — it measured, and nothing could fail it
 * (testbud#422), so it is not `passed` either. Exit 0, like `passed`.
 * `R` is the report: one of the measurements' reports, or what a
 * six-concept eval's `report` built.
 *
 * @public
 */
export type EvalOutcome<R = AnyReport> =
  | { readonly kind: "passed"; readonly report: R }
  | { readonly kind: "measured"; readonly report: R }
  | {
      readonly kind: "failed";
      readonly code: number;
      readonly message: string;
      readonly report: R | undefined;
    }
  | { readonly kind: "skipped"; readonly reason: string }
  | { readonly kind: "refused"; readonly message: string };

/** The exit code `testbud eval` gives each outcome. Pure. */
export function exitCodeOf(outcome: EvalOutcome<unknown>): number {
  switch (outcome.kind) {
    case "passed":
    case "measured":
      return 0;
    case "failed":
      return outcome.code;
    case "skipped":
      return 77;
    case "refused":
      return 1;
  }
}

/**
 * The exit code a CALLER of the eval sees. Equal to {@link exitCodeOf} except
 * for the unanswered-stub sentinel: the eval program exits 78 so `testbud eval`
 * can tell that failure apart, and the CLI then exits 2. The programmatic door
 * is the caller's process, so it gives the 2 directly. Pure.
 */
export function publicExitCodeOf(outcome: EvalOutcome<unknown>): number {
  const code = exitCodeOf(outcome);
  return code === UNANSWERED_STUB_EXIT_CODE ? UNANSWERED_STUB_VERB_EXIT : code;
}
