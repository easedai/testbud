/**
 * Tests for `src/eval-outcome.ts`: the note `testbud eval` prints for files
 * whose evidence was lost, named apart from a failed claim.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { incompleteNote, INCOMPLETE_EXIT_CODE } from "./eval-outcome.js";

test("incompleteNote names only the files that exited incomplete", () => {
  const note = incompleteNote([
    { file: "lost.eval.ts", code: INCOMPLETE_EXIT_CODE },
    { file: "false.eval.ts", code: 1 },
    { file: "ok.eval.ts", code: 0 },
  ]);
  // Guards: an outage is named on its own line, and a false claim is never folded into it (#1268).
  assert.equal(note.length, 1);
  assert.match(note.join(""), /lost\.eval\.ts/);
  assert.doesNotMatch(note.join(""), /false\.eval\.ts|ok\.eval\.ts/);
});

test("incompleteNote is silent when no file exited incomplete", () => {
  // Guards: a run with no lost evidence prints no incomplete line.
  assert.deepEqual(
    incompleteNote([
      { file: "false.eval.ts", code: 1 },
      { file: "skip.eval.ts", code: 77 },
    ]),
    [],
  );
});
