/**
 * How a six-concept eval ENDED, and the gate step that turns a report into a
 * verdict. Every way it can end is a variant, so no caller reads "no report"
 * as "passed"; only a TRUE claim passes.
 *
 * Pure.
 */
import type { UsageSummary } from "./bill.js";
import { judgeGate } from "./gate.js";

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

/** Judge `gate` over `report`: measured with no gate, else passed or failed. */
export function gated<R>(
  gate: ((view: never) => unknown) | undefined,
  report: R,
  ctx: {
    readonly bill: UsageSummary;
    readonly root: object;
    readonly missing: number;
  },
): Extract<KitOutcome<R>, { readonly kind: "measured" | "passed" | "failed" }> {
  if (gate === undefined) return { kind: "measured", bill: ctx.bill, report };
  const v = judgeGate(gate, report, { root: ctx.root, missing: ctx.missing });
  const { claims } = v;
  return v.verdict === "pass"
    ? { kind: "passed", bill: ctx.bill, report, claims }
    : {
        kind: "failed",
        why: `${v.truth}: ${v.why}`,
        bill: ctx.bill,
        report,
        claims,
      };
}
