/**
 * `collectVocabularyNotes` (`src/scan-core.ts`) carries a per-tool note's tool
 * as data (`VocabularyNote.term`), so a short view (the first screen of
 * `audit`) says the name and its replacement without cutting them out of the
 * full message; a grouped note keeps none.
 */
import { expect, it } from "vitest";
import { collectVocabularyNotes, type ScanAgent } from "./scan.js";
import type { ToolIssue } from "./core/tool-contract.js";

/** An agent whose only fields that matter here are its name, path and notes. */
const agentWith = (toolNotes: readonly ToolIssue[]): ScanAgent => ({
  name: "team:p",
  path: "agents/team/p.md",
  tools: [],
  toolIssues: [],
  mcpToolIssues: [],
  toolNotes,
  disallowedToolIssues: [],
  purity: "pure",
  effectBuckets: { readOnly: [], sideEffecting: [], unknown: [] },
  trifecta: null,
});

const note = (over: Partial<ToolIssue>): ToolIssue => ({
  tool: "Old",
  kind: "unknown",
  verdict: "retired",
  suggestion: null,
  severity: "advisory",
  message: "the long message",
  ...over,
});

it("a retired tool's note carries the tool and its replacement", () => {
  const [n] = collectVocabularyNotes(
    [],
    [agentWith([note({ replacedBy: "New" })])],
  );
  // Guards: a short view left to cut the replacement out of `message`.
  expect(n?.term).toEqual({
    unit: "team:p",
    tool: "Old",
    verdict: "retired",
    replacedBy: "New",
  });
});

it("a grouped conditional note carries no single tool", () => {
  const [n] = collectVocabularyNotes(
    [],
    [agentWith([note({ verdict: "conditional", condition: "in background" })])],
  );
  // Guards: a group of tools claimed as one tool's note.
  expect(n?.term).toBeUndefined();
});
