/**
 * The README's terminal picture is rendered from a real audit run; this keeps
 * it honest. It reruns the audit on the same fixture and compares the text with
 * the text the picture was drawn from, so changing what the audit prints fails
 * here until the picture is regenerated.
 */
import { readFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import {
  DRAWN_TEXT,
  REGENERATE,
  drawnText,
  gradedPart,
  runAudit,
} from "./render-audit-image.ts";

/** The pieces of each finding the README's first screen quotes from `audit`. */
const README_QUOTES = [
  'A hook never fires: matcher "Wrte" matches no tool',
  'use "Write"',
  ".claude/settings.json:4",
  "hook-matcher",
  "CLAUDE.md imports a file that is not there",
  "@missing-notes.md",
  "CLAUDE.md:5",
  "instruction-import-resolves",
] as const;

describe("README terminal picture", () => {
  it("shows what the audit prints today", () => {
    // Guards: a change to the audit's terminal output leaves the README picture stale.
    const now = drawnText(runAudit());
    const drawn = readFileSync(DRAWN_TEXT, "utf8");
    expect(now, `the README picture is stale; run: ${REGENERATE}`).toBe(drawn);
  });

  it("quotes findings the plain audit really prints", () => {
    // Guards: the README's first-screen findings drift from what `audit` prints.
    const readme = readFileSync(
      new URL("../README.md", import.meta.url),
      "utf8",
    );
    const output = stripVTControlCharacters(runAudit([]));
    for (const quote of README_QUOTES) {
      expect(readme, `README.md no longer quotes ${quote}`).toContain(quote);
      expect(output, `audit no longer prints ${quote}`).toContain(quote);
    }
  });

  it("refuses output without the parts it draws", () => {
    // Guards: a reshaped audit output fails loudly instead of drawing an empty picture.
    expect(() => gradedPart("no title here\n")).toThrow(/update gradedPart/);
  });
});
