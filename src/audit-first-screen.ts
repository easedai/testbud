/**
 * The first screen of `testbud audit`: what a person sees without asking for
 * more. The grade, one row per printed ring with one status phrase, the
 * alerts, the fixes worth doing first (`audit-fix-first.ts`), then one line
 * naming where the rest is. `--verbose` prints the full report instead.
 *
 * Nothing leaves this screen silently: every alert the scan raised is a line
 * here, and the fixes not shown are counted in the footer, which names where
 * they are. The rings read as their printed names (`PRINTED_RINGS`); the JSON
 * keeps the six keys.
 *
 * Pure: the report, the scan and the alert lines in, text out.
 */
import { sort } from "remeda";
import type { AuditReport } from "./audit-report.js";
import {
  bandTone,
  gradeDerivation,
  INSTRUCTIONS_ONLY_NOTE,
  printedBandScore,
  printedRings,
  type CategoryScore,
  type PrintedRingScore,
} from "./audit-score.js";
import { fixFirst, fixSlots, type FixSlot } from "./audit-fix-first.js";
import {
  byCost,
  deductionCount,
  GRADED_RINGS,
  notScoredLine,
  pluralizeLabel,
  ringDeductions,
  type Deduction,
} from "./score-core.js";
import { namesLine } from "./core/finding-groups.js";
import type { ScanReport } from "./scan.js";
import type { GradedView } from "./core/apply-rules.js";
import { plain, type Paint } from "./term-render.js";

type GradedPrinted = Extract<PrintedRingScore, { readonly advisory: false }>;

/** `1 note` / `2 notes`: a count and its noun. */
const counted = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/** One slot as numbered lines: where it reads, the problem, the edit, the units. */
function slotLines(s: FixSlot, i: number, paint: Paint): readonly string[] {
  const where =
    s.kind === "graded" ? paint("bad", s.ring) : paint("muted", "Note");
  const edit = s.edit === null ? [] : [`     ${paint("fix", "→")} ${s.edit}`];
  const names =
    s.names.length === 0
      ? []
      : [`     ${paint("muted", namesLine(s.names, " · "))}`];
  return [`  ${String(i + 1)}. ${where}: ${s.problem}`, ...edit, ...names];
}

/** The footer: how many fixes are not shown, and where they are. */
function footerLine(more: number, fullReport: string | null): string {
  const where =
    fullReport === null ? "run with --verbose" : `${fullReport} or --verbose`;
  return `  +${counted(more, "more finding", "more findings")} — ${where}`;
}

/** The "Fix first" block, or the line that says there is nothing to fix. */
function fixFirstLines(
  slots: readonly FixSlot[],
  fullReport: string | null,
  paint: Paint,
): readonly string[] {
  if (slots.length === 0) return [`${paint("good", "✓")} Nothing to fix.`];
  const { shown, more } = fixFirst(slots);
  return [
    "Fix first",
    ...shown.flatMap((s, i) => slotLines(s, i, paint)),
    ...(more > 0 ? [footerLine(more, fullReport)] : []),
  ];
}

/** `0 skills · 19 agents · 13 hooks`: what the harness ships. */
function inventoryLine(inv: AuditReport["inventory"]): string {
  const count = (n: number, noun: string): string =>
    `${String(n)} ${pluralizeLabel(n, noun)}`;
  return [
    count(inv.skills, "skill(s)"),
    count(inv.agents, "agent(s)"),
    count(inv.hooks, "hook(s)"),
    count(inv.commands, "command(s)"),
    ...(inv.mcp ? ["MCP"] : []),
  ].join(" · ");
}

/** The title, the grade, the inventory, and the arithmetic under the grade. */
function headLines(
  name: string,
  report: Pick<AuditReport, "score" | "inventory">,
  paint: Paint,
): readonly string[] {
  const s = report.score;
  const inv = paint("muted", inventoryLine(report.inventory));
  const title = `testbud audit · ${name}`;
  if (s.grade === null)
    return [title, `  not scored — ${notScoredLine(s.notScored)}   ${inv}`];
  const derivation = gradeDerivation(s);
  const grade = paint(
    bandTone(s.overall),
    `${s.grade}  ${String(s.overall)}/100`,
  );
  return [
    title,
    `  ${grade}   ${inv}`,
    ...(derivation === null ? [] : [`     ${paint("muted", derivation)}`]),
    ...(s.instructionsOnly ? [`     ${INSTRUCTIONS_ONLY_NOTE}`] : []),
  ];
}

/**
 * What a clean graded ring says, in a stranger's words. Wiring names the
 * skill trigger only when a skill was read: with none there is nothing to
 * route, and saying it works would claim a check that never ran.
 */
function allClear(p: GradedPrinted): string {
  switch (p.label) {
    case "Wiring":
      return p.members.some((c) => c.key === "Triggering" && c.score !== null)
        ? "every file, tool, event, script and skill trigger works as named"
        : "every file, tool, event and script works as named";
    case "Safety":
      return "nothing here can leak data through a prompt injection";
  }
}

/** The clean status: the all-clear, and the ungraded notes when there are any. */
function cleanStatus(p: GradedPrinted, paint: Paint): string {
  const notes = p.members.reduce(
    (n, c) => n + (c.advisoryFindings?.length ?? 0),
    0,
  );
  const noted =
    notes === 0 ? "" : ` · ${counted(notes, "note", "notes")}, not graded`;
  return `${paint("good", "✓")} ${allClear(p)}${noted}`;
}

/** The charged status: the costliest row, and how many other rows charge. */
function chargedStatus(
  p: GradedPrinted,
  charged: readonly Deduction[],
  paint: Paint,
): string {
  if (charged.length === 0) return cleanStatus(p, paint);
  const [top, ...others] = charged;
  const ok = (printedBandScore(p) ?? 0) >= 70;
  const glyph = paint(ok ? "warn" : "bad", ok ? "⚠" : "✗");
  const rest =
    others.length === 0
      ? ""
      : ` (+${counted(others.length, "more issue", "more issues")})`;
  const what = pluralizeLabel(top.n, top.short ?? top.label);
  return `${glyph} ${deductionCount(top)} ${what}${rest}`;
}

/** A graded ring's status phrase: n/a, clean, or its costliest problem. */
function gradedStatus(
  p: GradedPrinted,
  r: GradedView<ScanReport>,
  paint: Paint,
): string {
  if (p.score === null)
    return paint("muted", p.members[0]?.findings[0] ?? "nothing to assess");
  const rings = ringDeductions(r);
  const charged = sort(
    GRADED_RINGS.filter((k) => p.members.some((c) => c.key === k)).flatMap(
      (k) => rings[k].filter((d) => d.n > 0),
    ),
    byCost,
  );
  return chargedStatus(p, charged, paint);
}

/** `X of T tested`, or the bare gap when no honest denominator exists. */
function testedTally(r: GradedView<ScanReport>): string {
  const total = r.evaluable ?? 0;
  const gap = r.untestedHarness ?? r.untested;
  // `evaluable` counts what an eval could reach; a repo whose untested surfaces fall
  // outside it has no honest denominator, so it gets the bare gap instead of "0 of 0".
  if (total >= gap && total > 0)
    return `${String(total - gap)} of ${String(total)} tested`;
  return gap > 0 ? `${String(gap)} untested` : "all tested";
}

/** The tally, with the Tested ring's placement-only caveat (audit-score.ts) when no run is on record. */
function testedText(c: CategoryScore, r: GradedView<ScanReport>): string {
  if (c.score === null) return "nothing to test (n/a)";
  const ev = r.coverageEvidence;
  const placementOnly =
    ev !== undefined && ev.executed === 0 && ev.colocated > 0;
  return placementOnly
    ? `${testedTally(r)} (by file placement only, no run on record)`
    : testedTally(r);
}

/** `X of T evaluated`, `evals not measured`, or `evals n/a`: three states kept apart. */
function evaluatedText(c: CategoryScore, r: GradedView<ScanReport>): string {
  if (c.notMeasured === true) return "evals not measured";
  if (c.score === null) return "evals n/a";
  const total = r.evaluable ?? 0;
  const gap = r.unevaluated ?? total;
  return `${String(Math.max(0, total - gap))} of ${String(total)} evaluated`;
}

/** The Coverage line: a harness test and a real-model eval, out of what could have one. */
function coveragePhrase(
  members: readonly CategoryScore[],
  r: GradedView<ScanReport>,
): string {
  return members
    .map((c) => (c.key === "Tested" ? testedText(c, r) : evaluatedText(c, r)))
    .join(" · ");
}

/** One printed ring as one row: name, number, status. */
function ringLine(
  p: PrintedRingScore,
  r: GradedView<ScanReport>,
  paint: Paint,
): string {
  const name = p.label.padEnd(13);
  // Coverage grades nothing, so it never takes a band colour: muted, ○.
  if (p.advisory) {
    const phrase = `○ ${coveragePhrase(p.members, r)}   (not graded)`;
    return `  ${name}       ${paint("muted", phrase)}`;
  }
  const num = (p.score === null ? "n/a" : String(p.score)).padStart(4);
  const tone = bandTone(printedBandScore(p));
  return `  ${name} ${paint(tone, num)}  ${gradedStatus(p, r, paint)}`;
}

/** What the first screen is drawn from. */
export interface FirstScreenInput {
  /** The audited directory's name, for the title line. */
  readonly name: string;
  readonly report: Pick<AuditReport, "score" | "inventory">;
  readonly scan: GradedView<ScanReport>;
  /** The scan's alert lines (`auditAlerts`), one each under the rings. */
  readonly alerts: readonly string[];
  /** Where the full report is written, for the footer; `null` when none is. */
  readonly fullReport: string | null;
}

/** The first screen of a plain `audit`, as text. */
export function formatFirstScreen(
  input: FirstScreenInput,
  paint: Paint = plain,
): string {
  const { report, scan } = input;
  const alerts = input.alerts.map((a) => `  ${a}`);
  return [
    ...headLines(input.name, report, paint),
    "",
    ...printedRings(report.score.categories).map((p) =>
      ringLine(p, scan, paint),
    ),
    ...(alerts.length === 0 ? [] : ["", ...alerts]),
    "",
    ...fixFirstLines(fixSlots(scan, report.score), input.fullReport, paint),
  ].join("\n");
}
