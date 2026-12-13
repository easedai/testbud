/**
 * The first screen of `testbud audit`: what a person sees without asking for
 * more. The title with the grade at its right, what the harness ships, one
 * row per printed ring with one status phrase, the severe alerts and a count
 * of the rest, the fixes worth doing first (`audit-fix-first.ts`, worded by
 * `audit-fix-brief.ts`), then one line naming where the rest is. `--verbose`
 * prints the full report instead, the grade's arithmetic included.
 *
 * Nothing leaves this screen silently: a severe alert is a line here, every
 * other alert is counted on one line that names `--verbose`, and the fixes not
 * shown are counted in the footer, which names where they are. The rings read
 * as their printed names (`PRINTED_RINGS`); the JSON keeps the six keys.
 *
 * Plain text that reads the same with no colour and through a pipe: a thin
 * rule under the title, aligned columns, a blank line between fixes, and the
 * secondary lines muted through `paint`.
 *
 * Pure: the report, the scan and the alerts in, text out.
 */
import { sort } from "remeda";
import type { AuditReport } from "./audit-report.js";
import {
  bandTone,
  INSTRUCTIONS_ONLY_NOTE,
  printedBandScore,
  printedRings,
  type CategoryScore,
  type PrintedRingScore,
} from "./audit-score.js";
import {
  fixFirst,
  fixSlots,
  sessionCause,
  type FixSlot,
} from "./audit-fix-first.js";
import { unitCount, unitNoun } from "./audit-fix-brief.js";
import {
  byCost,
  deductionCount,
  GRADED_RINGS,
  notScoredLine,
  pluralizeLabel,
  ringDeductions,
  type Deduction,
} from "./score-core.js";
import { wiringResolved } from "./audit-wiring-claim.js";
import type { AuditAlert, ScanReport } from "./scan.js";
import type { GradedView } from "./core/apply-rules.js";
import { plain, type Paint } from "./term-render.js";

/** The screen's width: the title's grade sits at its right, the rule spans it. */
const WIDTH = 64;

/** How many of a fix's units are named before the rest are counted. */
const NAMES_SHOWN = 2;

type GradedPrinted = Extract<PrintedRingScore, { readonly advisory: false }>;

/** `a, b, +7 more`: the first names, then how many are left. */
function namesShown(names: readonly string[]): string {
  const rest = names.length - NAMES_SHOWN;
  const more = rest > 0 ? [`+${String(rest)} more`] : [];
  return [...names.slice(0, NAMES_SHOWN), ...more].join(", ");
}

/** One fix as numbered lines: the problem, the edit, the units it lists. */
function slotLines(s: FixSlot, i: number, paint: Paint): readonly string[] {
  const { problem, edit, names } = s.brief;
  const editLine = edit === null ? [] : [`     ${paint("fix", "→")} ${edit}`];
  const nameLine =
    names.length === 0 ? [] : [`       ${paint("muted", namesShown(names))}`];
  return [`  ${String(i + 1)}. ${problem}`, ...editLine, ...nameLine];
}

/** The footer: how many fixes are not shown, and where the rest is. */
function footerLine(more: number, fullReport: string | null): string {
  const parts = [
    ...(more > 0 ? [`+${String(more)} more`] : []),
    ...(fullReport === null ? [] : [`full report: ${fullReport}`]),
    fullReport === null ? "run with --verbose" : "or run with --verbose",
  ];
  return `  ${parts.join(" · ")}`;
}

/** The "Fix first" block, a blank line between fixes, or the line that says there is nothing to fix. */
function fixFirstLines(
  slots: readonly FixSlot[],
  fullReport: string | null,
  paint: Paint,
): readonly string[] {
  const { shown, more } = fixFirst(slots);
  const footer = paint("muted", footerLine(more, fullReport));
  if (slots.length === 0)
    return [`${paint("good", "✓")} Nothing to fix.`, "", footer];
  return [
    "Fix first",
    ...shown.flatMap((s, i) => [...slotLines(s, i, paint), ""]),
    footer,
  ];
}

/** `19 agents · 13 hooks`: what the harness ships, zero counts left out. */
function inventoryLine(inv: AuditReport["inventory"]): string {
  const counts: readonly (readonly [number, string])[] = [
    [inv.skills, "skill(s)"],
    [inv.agents, "agent(s)"],
    [inv.hooks, "hook(s)"],
    [inv.commands, "command(s)"],
  ];
  return [
    ...counts
      .filter(([n]) => n > 0)
      .map(([n, noun]) => `${String(n)} ${pluralizeLabel(n, noun)}`),
    ...(inv.mcp ? ["MCP"] : []),
  ].join(" · ");
}

/** `left …… right`, the right part flush with the screen's edge. */
function spread(left: string, right: string, paintRight: string): string {
  const gap = Math.max(3, WIDTH - left.length - right.length);
  return `${left}${" ".repeat(gap)}${paintRight}`;
}

/** The title with the grade at its right, what the harness ships, and a rule. */
function headLines(
  name: string,
  report: Pick<AuditReport, "score" | "inventory">,
  paint: Paint,
): readonly string[] {
  const s = report.score;
  const title = `testbud audit · ${name}`;
  const inv = inventoryLine(report.inventory);
  const right =
    s.grade === null ? "not scored" : `${s.grade}  ${String(s.overall)}/100`;
  const tone = s.grade === null ? "muted" : bandTone(s.overall);
  return [
    spread(title, right, paint(tone, right)),
    ...(inv === "" ? [] : [`  ${paint("muted", inv)}`]),
    ...(s.grade === null ? [`  ${notScoredLine(s.notScored)}`] : []),
    ...(s.instructionsOnly ? [`  ${INSTRUCTIONS_ONLY_NOTE}`] : []),
    paint("muted", "─".repeat(WIDTH)),
  ];
}

/**
 * What a clean graded ring says, in a stranger's words. Wiring names only the
 * references its checks resolved, and the skill trigger only when a skill was
 * read: saying more would claim a check that never ran.
 */
function allClear(p: GradedPrinted, ctx: RowContext): string {
  switch (p.label) {
    case "Wiring":
      return wiringResolved(
        ctx.scan,
        p.members.some((c) => c.key === "Triggering" && c.score !== null),
      );
    case "Safety":
      return "nothing here can leak data through a prompt injection";
  }
}

/** What a ring row needs beyond the ring: the scan, the inventory, the paint. */
interface RowContext {
  readonly scan: GradedView<ScanReport>;
  readonly inventory: AuditReport["inventory"];
  readonly paint: Paint;
}

/** The noun for `n` of the units a trifecta row counts against: agents, skills, or both. */
function inventoryNoun(n: number, inv: AuditReport["inventory"]): string {
  if (inv.skills === 0) return unitNoun(n, n);
  if (inv.agents === 0) return unitNoun(n, 0);
  return "skills and agents";
}

/** The costliest charged row, said with who it is about: agents or skills, not units. */
function topPhrase(top: Deduction, ctx: RowContext): string {
  switch (top.id) {
    case "trifecta-unit":
      return `${deductionCount(top)} ${inventoryNoun(top.outOf ?? top.n, ctx.inventory)} can read data, take in outside content and send it out`;
    case "trifecta-session": {
      const kinds = ctx.scan.trifectaFindings
        .filter(sessionCause)
        .map((t) => t.kind);
      const one = kinds.length === 1;
      const tail = one
        ? "inherits every tool, so it"
        : "inherit every tool, so they";
      return `${unitCount(kinds)} ${tail} can leak data`;
    }
    default:
      return `${deductionCount(top)} ${pluralizeLabel(top.n, top.short ?? top.label)}`;
  }
}

/** The charged status: the costliest row, said plainly, or the all-clear. */
function chargedStatus(
  p: GradedPrinted,
  top: Deduction | undefined,
  ctx: RowContext,
): string {
  const paint = ctx.paint;
  if (top === undefined) return `${paint("good", "✓")} ${allClear(p, ctx)}`;
  const ok = (printedBandScore(p) ?? 0) >= 70;
  const glyph = paint(ok ? "warn" : "bad", ok ? "⚠" : "✗");
  return `${glyph} ${topPhrase(top, ctx)}`;
}

/** A graded ring's status phrase: n/a, clean, or its costliest problem. */
function gradedStatus(p: GradedPrinted, ctx: RowContext): string {
  if (p.score === null)
    return ctx.paint("muted", p.members[0]?.findings[0] ?? "nothing to assess");
  const rings = ringDeductions(ctx.scan);
  const charged = sort(
    GRADED_RINGS.filter((k) => p.members.some((c) => c.key === k)).flatMap(
      (k) => rings[k].filter((d) => d.n > 0),
    ),
    byCost,
  );
  return chargedStatus(p, charged[0], ctx);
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

/** One printed ring as one row: name, number, status, in aligned columns. */
function ringLine(p: PrintedRingScore, ctx: RowContext, paint: Paint): string {
  const name = p.label.padEnd(10);
  // Coverage grades nothing, so it never takes a band colour: muted, ○.
  if (p.advisory) {
    const phrase = `○ ${coveragePhrase(p.members, ctx.scan)}`;
    return `  ${name} ${"–".padStart(3)}  ${paint("muted", phrase)}   ${paint("muted", "not graded")}`;
  }
  const num = (p.score === null ? "n/a" : String(p.score)).padStart(3);
  const tone = bandTone(printedBandScore(p));
  return `  ${name} ${paint(tone, num)}  ${gradedStatus(p, ctx)}`;
}

/** The severe alerts one line each, the rest counted on one line naming `--verbose`. */
function alertLines(
  alerts: readonly AuditAlert[],
  paint: Paint,
): readonly string[] {
  const own = alerts.filter((a) => a.shown === "own-line");
  const rest = alerts.length - own.length;
  const pointer =
    rest === 0
      ? []
      : [
          paint(
            "muted",
            `ℹ ${String(rest)} ${rest === 1 ? "note" : "notes"}, not graded · run with --verbose`,
          ),
        ];
  return [...own.map((a) => a.line), ...pointer].map((l) => `  ${l}`);
}

/** What the first screen is drawn from. */
export interface FirstScreenInput {
  /** The audited directory's name, for the title line. */
  readonly name: string;
  readonly report: Pick<AuditReport, "score" | "inventory">;
  readonly scan: GradedView<ScanReport>;
  /** The scan's alerts (`auditAlertList`): severe ones as lines, the rest counted. */
  readonly alerts: readonly AuditAlert[];
  /** Where the full report is written, for the footer; `null` when none is. */
  readonly fullReport: string | null;
}

/** The first screen of a plain `audit`, as text. */
export function formatFirstScreen(
  input: FirstScreenInput,
  paint: Paint = plain,
): string {
  const { report, scan } = input;
  const ctx: RowContext = { scan, inventory: report.inventory, paint };
  const alerts = alertLines(input.alerts, paint);
  return [
    ...headLines(input.name, report, paint),
    "",
    ...printedRings(report.score.categories).map((p) =>
      ringLine(p, ctx, paint),
    ),
    ...(alerts.length === 0 ? [] : ["", ...alerts]),
    "",
    ...fixFirstLines(fixSlots(scan, report.score), input.fullReport, paint),
  ].join("\n");
}
