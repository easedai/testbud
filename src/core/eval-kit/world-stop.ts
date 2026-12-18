/**
 * WORLD STOPS: the cases of one eval call whose world lost a run
 * (`stopsItsWorld`: a hook that never launched). Every other trial of such a
 * case would be lost the same way, so the engine does not start it
 * (`./execute.ts`). Keyed by the call's ledger, like its budget.
 */
import { stopsItsWorld } from "../run-loss.js";
import type { RunLoss } from "./samples.js";

/** The lost run a case's later trials are stopped by. */
export interface WorldLoss {
  readonly index: number;
  readonly trial: number;
  readonly cause: RunLoss;
  readonly why: string;
}

const STOPS = new WeakMap<object, ReadonlyMap<number, WorldLoss>>();

/**
 * The loss a not-started trial of case `index` carries, when a trial of it
 * was lost to its world in this call: the same cause, and why it did not run.
 */
export function worldStop(
  ledger: object,
  index: number,
): Pick<WorldLoss, "cause" | "why"> | undefined {
  const first = STOPS.get(ledger)?.get(index);
  return (
    first && {
      cause: first.cause,
      why: `not run: trial ${String(first.trial + 1)} of this case was lost to its world: ${first.why}`,
    }
  );
}

/** `lost`, remembered as its case's stop when it was lost to its world and is the first. */
export function rememberWorldLoss<L extends WorldLoss>(
  ledger: object,
  lost: L,
): L {
  const stops = STOPS.get(ledger) ?? new Map<number, WorldLoss>();
  if (stopsItsWorld(lost.cause) && !stops.has(lost.index))
    STOPS.set(ledger, new Map([...stops, [lost.index, lost]]));
  return lost;
}
