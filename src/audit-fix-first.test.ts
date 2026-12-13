/**
 * "Fix first" (`src/audit-fix-first.ts`): no finding leaves the default view
 * silently. Every graded row that charges owns a slot, the slots shown plus
 * the count the footer prints are every slot, each charged row gets a shown
 * slot before any row gets a second, and a row that caps the grade leads (R5).
 */
import { describe, expect, it } from "vitest";
import {
  FIX_FIRST_SHOWN,
  fixFirst,
  fixSlots,
  type FixSlot,
} from "./audit-fix-first.js";
import { auditScore } from "./audit-score.js";
import type { ScanReport } from "./scan.js";
import { GRADED_RINGS, ringDeductions } from "./score-core.js";
import {
  CLEAN_REPORT,
  FINDINGS,
  reportWith,
  scoringSweep,
} from "./score-fixtures.test-support.js";

const slotsOf = (r: ScanReport): readonly FixSlot[] =>
  fixSlots(r, auditScore(r));

/** The ids of every graded row that charged something. */
const chargedIds = (r: ScanReport): ReadonlySet<string> => {
  const rings = ringDeductions(r);
  return new Set(
    GRADED_RINGS.flatMap((k) =>
      rings[k].filter((d) => d.n > 0).map((d) => d.id),
    ),
  );
};

/** The rows a list of slots names, in order. */
const rowsOf = (slots: readonly FixSlot[]): readonly string[] =>
  slots.flatMap((s) => (s.kind === "graded" ? [s.deduction] : []));

describe("Fix first never drops a finding", () => {
  it.each(scoringSweep())("$name", ({ report }) => {
    const slots = slotsOf(report);
    const { shown, more } = fixFirst(slots);
    // Guards: a slot neither shown nor counted vanishes from the default view (R5).
    expect(shown.length + more).toBe(slots.length);
    expect(shown.length).toBeLessThanOrEqual(FIX_FIRST_SHOWN);
    // Guards: a row charged in the grade but never named as a fix.
    expect(new Set(rowsOf(slots))).toEqual(chargedIds(report));
    // Guards: two slots saying the same thing spend the screen twice.
    const said = slots.map((s) => JSON.stringify([s.problem, s.edit]));
    expect(new Set(said).size).toBe(said.length);
  });
});

describe("the order Fix first shows", () => {
  it("gives each charged row a shown slot before any row gets a second", () => {
    const r = reportWith([
      FINDINGS["trifecta-unit"](13),
      FINDINGS["dead-tool"](2),
      FINDINGS.overlap(1),
    ]);
    const rows = rowsOf(fixFirst(slotsOf(r)).shown);
    // Guards: one row with many findings filling the screen and hiding the others (R5).
    expect(new Set(rows).size).toBe(rows.length);
    expect(new Set(rows)).toEqual(chargedIds(r));
  });

  it("puts a row that caps the grade first", () => {
    const r = reportWith([
      FINDINGS["trifecta-unit"](13),
      FINDINGS["dead-tool"](1),
    ]);
    // Guards: the finding that holds the grade at its cap must lead (R5 order).
    expect(rowsOf(fixFirst(slotsOf(r)).shown)[0]).toBe("dead-tool");
  });

  it("is empty for a clean report", () => {
    // Guards: a clean report inventing a fix.
    expect(slotsOf(reportWith([], CLEAN_REPORT))).toEqual([]);
  });
});
