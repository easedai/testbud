/**
 * Tests for the engine's Samples (src/core/eval-samples.ts): every way to
 * narrow them keeps the lost runs counted, with their reason.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { cannotTell } from "./eval-kit.js";
import { engineSamples } from "./eval-samples.js";
import { at, field } from "./eval-kit.test-support.js";

test("Samples: filter keeps removed runs as excluded, map counts cannot-tell, byCase keeps an all-dropped case", () => {
  const s = engineSamples(
    [at(0, 1), at(0, 2, 1)],
    [{ case: { index: 1 }, index: 1, trial: 0, reason: "errored", why: "x" }],
  );
  const f = s.filter((x) => x.value > 1, "warm-up");
  assert.equal(f.dropped.filter((d) => d.reason === "excluded").length, 1);
  const m = s.map((v) => (v > 1 ? v : cannotTell("small")));
  assert.equal(m.dropped.filter((d) => d.reason === "cannot-tell").length, 1);
  assert.deepEqual(
    s.byCase().map((g) => g.index),
    [0, 1],
  );
  assert.equal(s.where((c) => field(c, "index") === 1).scored.length, 0);
});
