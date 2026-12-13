/**
 * "Fix first": every fix an audit holds, as slots, and the few a person sees
 * first. A slot is one finding group (what is wrong, the edit, the units it
 * names); a graded row with no group of its own is one slot read from its
 * label, so every row the grade charges owns at least one slot. The slots not
 * shown are counted, never dropped: `shown.length + more` is every slot.
 *
 * Pure: the scan and its score in, slots out. The first screen
 * (`audit-first-screen.ts`) renders them.
 */
import { sortBy, uniqueBy } from "remeda";
import type { AuditReport } from "./audit-report.js";
import { groupFindings } from "./core/finding-groups.js";
import type { GradedView } from "./core/apply-rules.js";
import type { ScanReport } from "./scan.js";
import { explainScore } from "./score-explainer.js";
import {
  deductionLine,
  GRADED_RINGS,
  PRINTED_GRADED_RINGS,
  reportDeductions,
  ringDeductions,
  type Deduction,
  type DeductionId,
  type PrintedGradedLabel,
} from "./score-core.js";

/** How many fixes the first screen shows before it counts the rest. */
export const FIX_FIRST_SHOWN = 3;

/** What a slot says: the problem, the edit when one is known, the units it names. */
interface SlotBody {
  readonly problem: string;
  readonly edit: string | null;
  readonly names: readonly string[];
}

/**
 * One thing to fix. A `graded` slot belongs to a row the grade charges and
 * reads under its printed ring; a `note` moves no grade.
 */
export type FixSlot =
  | (SlotBody & {
      readonly kind: "graded";
      readonly ring: PrintedGradedLabel;
      readonly deduction: DeductionId;
    })
  | (SlotBody & { readonly kind: "note" });

type TrifectaFinding = ScanReport["trifectaFindings"][number];

/** A trifecta finding's row: the session's (inherited or fenced) or the units'. */
const sessionCause = (t: TrifectaFinding): boolean =>
  t.finding.cause === "session" || t.finding.cause === "fence";

/** The trifecta findings of one row, grouped by problem and edit. */
function trifectaBodies(
  r: GradedView<ScanReport>,
  session: boolean,
): readonly SlotBody[] {
  return groupFindings(
    r.trifectaFindings
      .filter((t) => sessionCause(t) === session)
      .map((t) => ({
        name: t.name,
        problem: t.finding.problem,
        edit: t.finding.edit,
      })),
  );
}

/** A row's explanations, when they name every finding it counts. */
function explainedBodies(
  r: GradedView<ScanReport>,
  id: DeductionId,
): readonly SlotBody[] {
  return explainScore(r)
    .filter((e) => e.deduction === id)
    .map((e) => ({ problem: e.cause, edit: e.fix, names: [e.surface] }));
}

/** A graded row's slots: its groups, or its label when nothing names its findings. */
function rowBodies(
  d: Deduction,
  r: GradedView<ScanReport>,
): readonly SlotBody[] {
  const bodies =
    d.id === "trifecta-unit" || d.id === "trifecta-session"
      ? trifectaBodies(r, d.id === "trifecta-session")
      : explainedBodies(r, d.id);
  return bodies.length > 0
    ? bodies
    : [{ problem: deductionLine(d), edit: null, names: [] }];
}

/** Where a row sits in the headline's order (`reportDeductions`). */
const rankOf = (r: GradedView<ScanReport>): ReadonlyMap<DeductionId, number> =>
  new Map(reportDeductions(r).map((d, i) => [d.id, i] as const));

/**
 * The charged rows, each with the printed ring it reads under: a row that
 * caps the grade first, then the headline's order.
 */
function chargedRows(
  r: GradedView<ScanReport>,
): readonly { readonly ring: PrintedGradedLabel; readonly d: Deduction }[] {
  const rings = ringDeductions(r);
  const rank = rankOf(r);
  const rows = sortBy(
    PRINTED_GRADED_RINGS.flatMap((p) =>
      p.keys.flatMap((k) =>
        rings[k].filter((d) => d.n > 0).map((d) => ({ ring: p.label, d })),
      ),
    ),
    (x) => rank.get(x.d.id) ?? 0,
  );
  return [...rows.filter((x) => x.d.caps), ...rows.filter((x) => !x.d.caps)];
}

/** Named items grouped by problem, as notes with no edit. */
function grouped(
  items: readonly { readonly name: string; readonly problem: string }[],
): readonly SlotBody[] {
  return groupFindings(items.map((i) => ({ ...i, edit: "" }))).map((g) => ({
    problem: g.problem,
    edit: null,
    names: g.names,
  }));
}

/** The scan's ungraded notes: unvouched names, delegation risks, long descriptions. */
function scanNotes(r: GradedView<ScanReport>): readonly SlotBody[] {
  return [
    ...grouped(
      (r.vocabularyNotes ?? []).map((n) => ({
        name: n.where,
        problem: n.message,
      })),
    ),
    ...grouped(
      r.delegationTrifecta.map((d) => ({
        name: d.finding.name,
        problem: d.finding.message,
      })),
    ),
    ...grouped(
      r.descriptionBudgetIssues.map((i) => ({
        name: i.name,
        problem: i.message,
      })),
    ),
  ];
}

/** Notes that move no grade: the scan's, then each graded ring's advisories. */
function noteBodies(
  r: GradedView<ScanReport>,
  score: AuditReport["score"],
): readonly SlotBody[] {
  const advisories = score.categories
    .filter((c) => GRADED_RINGS.some((k) => k === c.key))
    .flatMap((c) => c.advisoryFindings ?? [])
    .map((problem) => ({ problem, edit: null, names: [] }));
  return [...scanNotes(r), ...advisories];
}

/**
 * Every fix the report holds, once each: the graded rows' slots first (a row
 * that caps the grade before one that does not, then the headline order),
 * then the notes. Two slots saying the same problem and edit are one.
 */
export function fixSlots(
  r: GradedView<ScanReport>,
  score: AuditReport["score"],
): readonly FixSlot[] {
  const graded = chargedRows(r).flatMap(({ ring, d }) =>
    rowBodies(d, r).map(
      (b): FixSlot => ({ kind: "graded", ring, deduction: d.id, ...b }),
    ),
  );
  const notes = noteBodies(r, score).map(
    (b): FixSlot => ({ kind: "note", ...b }),
  );
  return uniqueBy([...graded, ...notes], (s) =>
    JSON.stringify([s.problem, s.edit]),
  );
}

/** The fixes shown first, and how many are left for the footer to count. */
export interface FixFirst {
  readonly shown: readonly FixSlot[];
  readonly more: number;
}

/**
 * The fixes shown first: one per graded row, in order, so one row with many
 * findings cannot fill the screen; then notes into the slots left. Everything
 * else is counted, never dropped: `shown.length + more` is every slot.
 */
export function fixFirst(
  slots: readonly FixSlot[],
  n: number = FIX_FIRST_SHOWN,
): FixFirst {
  const perRow = uniqueBy(
    slots.filter((s) => s.kind === "graded"),
    (s) => (s.kind === "graded" ? s.deduction : s.kind),
  ).slice(0, n);
  const notes = slots
    .filter((s) => s.kind === "note")
    .slice(0, n - perRow.length);
  const shown = [...perRow, ...notes];
  return { shown, more: slots.length - shown.length };
}
