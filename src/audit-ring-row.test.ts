/**
 * A ring row of the plain `audit` first screen (`src/audit-ring-row.ts`) fits
 * the screen's width for EVERY deduction it can name, at a worst-case count,
 * in both numbers, with the longest unit noun and the longest ring name. The
 * whole table is walked, so a new deduction's words are held to the width the
 * day they are written.
 */
import { expect, it } from "vitest";
import {
  ROW_PHRASE,
  ROW_WIDTH,
  phraseText,
  ringRow,
  rowPhrase,
  SAFETY_ALL_CLEAR,
} from "./audit-ring-row.js";
import { PRINTED_RINGS } from "./score-core.js";

/** The longest printed ring name, so the row is measured at its widest. */
const LONGEST_LABEL = PRINTED_RINGS.map((r) => r.label).reduce(
  (a, b) => (b.length > a.length ? b : a),
  "",
);
/** The widest count a row prints: `999 of 999`. */
const WORST_COUNT = "999 of 999";
/** The widest unit noun a trifecta row prints. */
const WORST_NOUN = "skills and agents";

const widest = (status: string): string =>
  ringRow(LONGEST_LABEL, "100", `⚠ ${status}`);

const rows = Object.entries(ROW_PHRASE);

it("walks a table that holds every deduction", () => {
  // Guards: an empty table passing the width check below by checking nothing.
  expect(rows.length).toBeGreaterThan(0);
});

it.each(rows)("the row for %s fits the first screen", (_id, phrase) => {
  for (const n of [1, 999]) {
    const row = widest(
      phraseText(phrase, { count: WORST_COUNT, n, unitNoun: WORST_NOUN }),
    );
    // Guards: a ring row wrapping on the first screen, or running past the fixes under it.
    expect(row.length, row).toBeLessThanOrEqual(ROW_WIDTH);
  }
});

it("the Safety all-clear fits the first screen", () => {
  const row = ringRow(LONGEST_LABEL, "100", `✓ ${SAFETY_ALL_CLEAR}`);
  // Guards: the clean Safety row wrapping on the first screen.
  expect(row.length, row).toBeLessThanOrEqual(ROW_WIDTH);
});

it("a phrase agrees with its count", () => {
  // Guards: `1 hooks never fire` or `2 hook never fires`.
  expect(rowPhrase("dead-matcher", { count: "1", n: 1 })).toBe(
    "1 hook never fires",
  );
  expect(rowPhrase("dead-matcher", { count: "2", n: 2 })).toBe(
    "2 hooks never fire",
  );
  // Guards: a trifecta row losing who it is about.
  expect(
    rowPhrase("trifecta-session", { count: "2", n: 2, unitNoun: "skills" }),
  ).toBe("2 skills can leak data");
});
