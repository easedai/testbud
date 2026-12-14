/**
 * How one Fix first slot is printed (`src/audit-fix-lines.ts`): every line fits
 * the screen, the where-line names the finding's place and rule only when the
 * slot carries them, and the rule sits flush with the screen's edge.
 */
import { describe, expect, it } from "vitest";
import type { FixSlot } from "./audit-fix-first.js";
import { WIDTH, slotLines } from "./audit-fix-lines.js";
import type { SourceLine } from "./core/matcher-location.js";
import { plain } from "./term-render.js";

const RULE = "some-rule";
const words = (problem: string, names: readonly string[] = []): FixSlot => {
  const body = { problem, edit: "do the edit", names };
  return { kind: "note", ...body, brief: body, source: { kind: "words" } };
};
const found = (line: SourceLine, names: readonly string[] = []): FixSlot => ({
  ...words("a problem", names),
  source: {
    kind: "finding",
    at: { path: "dir/file.json", line },
    rule: { kind: "rule", id: RULE },
  },
});
const linesOf = (s: FixSlot): readonly string[] => slotLines(s, 0, plain);

describe("a Fix first slot's lines", () => {
  it("fit the screen however long the problem", () => {
    const long = Array.from({ length: 40 }, (_, i) => `word${String(i)}`);
    const lines = linesOf(words(long.join(" ")));
    // Guards: a problem printed on one line past the screen's edge.
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.every((l) => l.length <= WIDTH)).toBe(true);
  });

  it("name no place and no rule for a slot read from words", () => {
    const lines = linesOf(words("a problem"));
    // Guards: a where-line invented for a slot with no finding behind it.
    expect(lines).toHaveLength(2);
  });

  it("name the file and line, the rule flush with the edge", () => {
    const where = linesOf(found({ kind: "line", line: 7 })).at(-1) ?? "";
    expect(where.trim().startsWith("dir/file.json:7")).toBe(true);
    // Guards: the rule printed anywhere but the screen's right edge.
    expect(where.endsWith(RULE)).toBe(true);
    expect(where).toHaveLength(WIDTH);
  });

  it("name the file alone when its line is not known", () => {
    const where = linesOf(found({ kind: "not-json" })).at(-1) ?? "";
    // Guards: a guessed line number, or the file dropped with the line.
    expect(where).toContain("dir/file.json");
    expect(where).not.toContain("dir/file.json:");
  });

  it("move the rule to a line of its own when the place leaves no room", () => {
    const names = ["a-very-long-skill-name", "another-very-long-skill-name"];
    const lines = linesOf(found({ kind: "line", line: 1 }, names));
    const [place, rule] = lines.slice(-2);
    // Guards: the rule overrunning the screen or touching the names.
    expect(place?.includes(RULE)).toBe(false);
    expect(rule?.trim()).toBe(RULE);
    expect(rule).toHaveLength(WIDTH);
  });
});
