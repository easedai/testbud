/**
 * Tests for the built-in scorers (./scorers.ts): a run with no
 * evidence for the fact is "cannot tell", never a default value.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { reported, unreported } from "../reported.js";
import { isCannotTell } from "./cannot-tell.js";
import { context } from "./recorded.test-support.js";
import type { Run } from "./run.js";
import { cost, whichSkill } from "./scorers.js";

const ctx = context<unknown>({});
const skill = (id: string) => ({ id, isError: false, resultText: "" });

test("whichSkill: the first skill that fired, null when none, cannot-tell when unobservable", () => {
  const s = whichSkill();
  assert.equal(
    s({ skills: { observable: true, fired: [skill("a"), skill("b")] } }, ctx),
    "a",
  );
  assert.equal(s({ skills: { observable: true, fired: [] } }, ctx), null);
  const u = s(
    { skills: { observable: false, harness: "h", why: "no hook events" } },
    ctx,
  );
  // Guards: an adapter that cannot observe firing never reads as "none fired".
  assert.ok(isCannotTell(u));
  assert.deepEqual(s.meta?.requires, ["skillFiring"]);
});

test("cost: the reported USD, cannot-tell when the harness reported none (never 0)", () => {
  const c = cost();
  const usage = (costUsd: Run["usage"]["costUsd"]): Pick<Run, "usage"> => ({
    usage: {
      costUsd,
      durationMs: 5,
      tokens: unreported("h", "x"),
      cacheTokens: unreported("h", "x"),
    },
  });
  assert.equal(c(usage(reported(0.3)), ctx), 0.3);
  // Guards: B4c, a harness that reports no USD.
  const r = c(usage(unreported("h", "the harness reports no USD")), ctx);
  assert.ok(isCannotTell(r));
  assert.equal(isCannotTell(r) ? r.why : r, "the harness reports no USD");
});
