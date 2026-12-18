/**
 * RUN LOSS: whether a real-model run is evidence a scorer may read, or a run
 * that was lost. The one rule every path that scores or counts a real run
 * decides by: `runEval`'s trials, the six-concept eval's run port,
 * `measureTriggerRate`, the selection runs, the audit's gate eval and its
 * reference draft.
 *
 * ONE SEAM, BEFORE ANY SCORER: {@link classifyRun} turns a raw run into a
 * tagged value, finished or lost, and only its finished branch carries a
 * {@link FinishedOut}. The trace reader every scorer reads through takes a
 * `FinishedOut`, never a raw `RunOut`, so a path that would score a lost run
 * does not type-check: loss is decided by the type of the input, not by a
 * check each caller has to remember (three rounds of review found a shape
 * that forgot it).
 *
 * WHY HERE AND NOT IN A DRIVER: loss used to be decided by each driver's
 * optional `runError` alone, and a driver can only name the failures it knows
 * about. Codex's read only its `error` and `turn.failed` events, so a run the
 * timeout killed, or one that crashed with no event (exit 101), was scored
 * as a clean "the agent did not do it": a should-not gate passed on a run that
 * never finished, `--update` recorded it and `--check` replayed it. A
 * third-party driver with no `runError` at all had the same hole. So the facts
 * every run has decide first, whatever the driver says: a run the timeout
 * killed, one a signal ended, and one that exited non-zero are lost. The
 * evidence a run completed is positive: its own exit 0, the one completion
 * signal every harness process gives. A driver's `runError` can then only ADD
 * a reason (a 429 inside a zero-exit run, a turn the harness marked failed);
 * it is never asked about a run already lost, so it cannot clear one.
 *
 * ESLint refuses a read of `runError` anywhere else in `src/`, so a new path
 * that scores runs cannot consult the driver's hook on its own again.
 *
 * Pure.
 */
import type { Opaque } from "ts-essentials";

import type { EvalDriver, RunOut } from "./eval-driver.js";

/** The part of a driver that can add a reason a run is lost. */
export type LossReader = Pick<EvalDriver, "runError">;

/**
 * What ended a lost run, as a type: the timeout, a non-zero exit, a signal,
 * or the harness saying the turn failed (a rate limit, an error event).
 */
export type LossCause =
  | { readonly kind: "timed-out" }
  | { readonly kind: "exited"; readonly code: number }
  | { readonly kind: "signal"; readonly signal: string | null }
  | { readonly kind: "harness-error" };

/** A lost run: what ended it, and the sentence that says so. */
export interface Loss {
  readonly cause: LossCause;
  readonly why: string;
}

/** Why the process itself says the run did not complete, or null for an exit 0. */
function processLoss(out: Readonly<RunOut>): Loss | null {
  if (out.timedOut === true)
    return {
      cause: { kind: "timed-out" },
      why: "the timeout killed the run before it finished",
    };
  // A runner written in JavaScript may hand back `null` for a killed process.
  const code: unknown = out.code;
  if (code === 0) return null;
  if (typeof code === "number" && code > 0)
    return {
      cause: { kind: "exited", code },
      why: `the harness exited ${String(code)}`,
    };
  const signal = out.signal ?? null;
  const named = signal === null ? "" : ` (${signal})`;
  return {
    cause: { kind: "signal", signal },
    why: `a signal${named} ended the run before it exited`,
  };
}

/**
 * How `out` was lost, or null when it is evidence: the process facts first,
 * then the driver's own reason, if it has one.
 */
export function lossOf(out: Readonly<RunOut>, driver: LossReader): Loss | null {
  const harness = (): Loss | null => {
    const why = driver.runError?.(out) ?? null;
    return why === null ? null : { cause: { kind: "harness-error" }, why };
  };
  return processLoss(out) ?? harness();
}

/**
 * A run the loss rule read as finished: the only run a trace reader, a
 * measure or a scorer takes. Made by {@link classifyRun} alone.
 */
export type FinishedOut = Opaque<Readonly<RunOut>, "FinishedOut">;

/**
 * A raw run, classified once: `finished`, evidence a scorer may read, or
 * `lost`, with what ended it. A lost run keeps its raw output for what it
 * billed, which is never a score.
 */
export type ClassifiedRun =
  | { readonly kind: "finished"; readonly out: FinishedOut }
  | {
      readonly kind: "lost";
      readonly loss: Loss;
      readonly out: Readonly<RunOut>;
    };

/** Classify `out` by {@link lossOf}: the one door to a {@link FinishedOut}. */
export function classifyRun(
  out: Readonly<RunOut>,
  driver: LossReader,
): ClassifiedRun {
  const loss = lossOf(out, driver);
  return loss === null
    ? // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the brand's one door: `lossOf` just found this run finished.
      { kind: "finished", out: out as FinishedOut }
    : { kind: "lost", loss, out };
}
