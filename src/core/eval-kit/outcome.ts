/**
 * How a six-concept eval ENDED, and the gate step that turns a report into a
 * verdict. Every way it can end is a variant, so no caller reads "no report"
 * as "passed"; only a TRUE claim passes.
 *
 * Pure.
 */
import type { UsageSummary } from "./bill.js";
import { judgeGate, type GateVerdict } from "./gate.js";

/** How a six-concept eval ended. Every way is a variant: no caller reads "no report" as "passed". */
export type KitOutcome<R> =
  | { readonly kind: "skipped"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "incomplete";
      readonly why: string;
      readonly bill: UsageSummary;
    }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly bill: UsageSummary;
      readonly report?: R;
      /** The claims the gate judged: 0 when it never reached one. */
      readonly claims: number;
      /** Judged over what the eval lock recorded: nothing ran. */
      readonly replayed?: true;
    }
  | {
      readonly kind: "measured";
      readonly bill: UsageSummary;
      readonly report: R;
      /** Judged over what the eval lock recorded: nothing ran. */
      readonly replayed?: true;
    }
  | {
      readonly kind: "passed";
      readonly bill: UsageSummary;
      readonly report: R;
      /** The claims the gate judged, each TRUE. */
      readonly claims: number;
      /** Judged over what the eval lock recorded: nothing ran. */
      readonly replayed?: true;
    };

/**
 * Judge `gate` over `report`: measured with no gate, else passed, failed or
 * incomplete. A claim that is UNKNOWN (no signal: an `abDelta` with no
 * difference measured, a `Stat` of no run, an `every` over nothing) had no
 * evidence to judge, so the eval is incomplete (exit 3), never failed: 1 is
 * kept for a claim that is false, "the harness got worse".
 */
export function gated<R>(
  gate: ((view: never) => unknown) | undefined,
  report: R,
  ctx: {
    readonly bill: UsageSummary;
    readonly root: object;
    readonly missing: number;
  },
): Extract<
  KitOutcome<R>,
  { readonly kind: "measured" | "passed" | "failed" | "incomplete" }
> {
  if (gate === undefined) return { kind: "measured", bill: ctx.bill, report };
  const v = judgeGate(gate, report, { root: ctx.root, missing: ctx.missing });
  if (v.verdict === "pass")
    return { kind: "passed", bill: ctx.bill, report, claims: v.claims };
  return notPassed(v, report, ctx.bill);
}

/** A gate that did not pass: incomplete over an UNKNOWN claim, else failed. */
function notPassed<R>(
  v: Extract<GateVerdict, { readonly verdict: "fail" }>,
  report: R,
  bill: UsageSummary,
): Extract<KitOutcome<R>, { readonly kind: "failed" | "incomplete" }> {
  if (v.truth === "unknown")
    return {
      kind: "incomplete",
      why: `no claim could be judged, its evidence is missing: ${v.why}`,
      bill,
    };
  const why = `${v.truth}: ${v.why}`;
  return { kind: "failed", why, bill, report, claims: v.claims };
}
