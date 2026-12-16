/**
 * `testbud eval` on a six-concept description (`cases`, `task`, `score`,
 * `report`): the engine (`src/core/eval-kit/`) plans, runs and gates it on the
 * harness's live run port (`./eval-kit-live.ts`), and this maps how it ended
 * to a run's outcome and the lines it prints. Missing evidence (`incomplete`)
 * and a claim that is not TRUE (`failed`) both fail the run.
 */
import type { HarnessAdapter } from "./core/adapter.js";
import type { EvalHost } from "./core/eval-host.js";
import type { UsageSummary } from "./core/eval-kit/bill.js";
import { isKitDef, type EvalDef } from "./core/eval-kit/def.js";
import { runKitEval, type KitOutcome } from "./core/eval-kit/engine.js";
import {
  kitInputReader,
  kitRunPort,
  type KitRunMachine,
} from "./eval-kit-live.js";
import type { EvalOutcome } from "./eval-outcome.js";

/**
 * Whether `x` is written in the six-concept form. The engine parses it at its
 * own boundary (`parseDef`), so this only picks the door.
 */
export const isKitForm = (
  x: unknown,
): x is EvalDef<unknown, unknown, unknown> => isKitDef(x);

/** Where a six-concept eval runs, and what the command line changed. */
export interface KitWiring {
  /** The harness the runs drive; without it the eval is refused. */
  readonly adapter?: HarnessAdapter;
  readonly host: EvalHost | undefined;
  /** Where each run's tree is laid out; without it the eval is refused. */
  readonly machine?: KitRunMachine;
  /** `--trials`: replaces the description's `trials`. */
  readonly trials?: number;
  /** Names the eval in a failure. */
  readonly label: string;
}

/** How the run ended, and the lines it prints to stdout before its verdict. */
export interface KitVerdict {
  readonly outcome: EvalOutcome<unknown>;
  readonly lines: readonly string[];
}

const UNWIRED =
  "no harness is wired to run a cases/task/score/report eval here: run it with testbud eval";

/** Run `def` on `w.adapter`'s harness. */
export async function runKitForm(
  def: EvalDef<unknown, unknown, unknown>,
  w: KitWiring,
): Promise<KitVerdict> {
  if (w.adapter === undefined || w.machine === undefined)
    return kitVerdict({ kind: "refused", why: UNWIRED }, w.label);
  const port = await kitRunPort(w.adapter, def, {
    host: w.host,
    machine: w.machine,
  });
  const outcome = await runKitEval(
    w.trials === undefined ? def : { ...def, trials: w.trials },
    { port, io: kitInputReader(w.machine) },
  );
  return kitVerdict(outcome, w.label);
}

const UNGATED = "ungated: this eval declares no assert, so nothing failed it";

/** How the engine's outcome reads as a run's. Pure. */
export function kitVerdict(
  outcome: KitOutcome<unknown>,
  label: string,
): KitVerdict {
  switch (outcome.kind) {
    case "skipped":
      return {
        outcome: { kind: "skipped", reason: outcome.why },
        lines: [`SKIPPED: ${outcome.why}`],
      };
    case "refused":
      return {
        outcome: { kind: "refused", message: `✗ ${label}: ${outcome.why}` },
        lines: [],
      };
    case "incomplete":
      return lost(outcome.bill, `✗ ${label}: incomplete: ${outcome.why}`);
    case "failed":
      return lost(outcome.bill, `✗ ${label}: ${outcome.why}`, outcome.report);
    case "measured":
    case "passed":
      return ran(outcome);
  }
}

/** A run that measured: `passed` under its gate, `measured` with none. */
function ran(
  o: Extract<KitOutcome<unknown>, { readonly kind: "measured" | "passed" }>,
): KitVerdict {
  const bill = billLine(o.bill);
  return {
    outcome: { kind: o.kind, report: o.report },
    lines: o.kind === "measured" ? [bill, UNGATED] : [bill],
  };
}

/** A failed run, exit 1: the claim was not TRUE, or its evidence is missing. */
function lost(
  bill: UsageSummary,
  message: string,
  report?: unknown,
): KitVerdict {
  return {
    outcome: { kind: "failed", code: 1, message, report },
    lines: [billLine(bill)],
  };
}

/** What the runs spent, as the harness reported it: never a cost it did not print. Pure. */
export function billLine(b: UsageSummary): string {
  const unpriced =
    b.costUnreportedRuns > 0
      ? ` (${String(b.costUnreportedRuns)} run(s) reported no cost)`
      : "";
  const cost =
    b.costUnreportedRuns === b.runs
      ? "cost not reported"
      : `$${b.totalCostUsd.toFixed(4)}${unpriced}`;
  return `${String(b.runs)} run(s) · ${cost} · ${String(Math.round(b.totalDurationMs / 1000))}s`;
}
