/**
 * The budget `execute` hands each run (`./execute.ts`): with runs in flight at
 * once, the caps they hold plus what was already charged stay under
 * `maxCostUsd`, whichever way a run ends.
 */
import { describe, expect, it } from "vitest";
import type { EvalDef } from "./def.js";
import { execute, LostRun, type RunPort } from "./execute.js";
import { fakeRun, paidUsage } from "./fake-run.test-support.js";
import type { Plan } from "./plan.js";

const def = (
  patch: Partial<EvalDef<null, number, unknown>>,
): EvalDef<null, number, unknown> => ({
  cases: () => [null],
  trials: 1,
  task: () => ({ prompt: "p" }),
  score: () => 1,
  report: () => ({}),
  ...patch,
});

const plan = (trials: number): Plan<null> => ({
  cases: [null],
  requests: [{ prompt: "p" }],
  trials,
});

const tick = () => new Promise((r) => setTimeout(r, 1));

/**
 * A port whose runs overlap; each spends `spend(cap)` and ends as `end` says.
 * It records the highest charged-plus-held total it saw at any run's start.
 */
function overlappingPort(
  spend: (cap: number) => number,
  end: (i: number) => "ok" | "lost" | "throw" = () => "ok",
): RunPort & { readonly caps: number[]; peak: () => number } {
  const caps: number[] = [];
  const held = new Set<number>();
  let charged = 0;
  let peak = 0;
  let next = 0;
  return {
    harness: "fake",
    caps,
    peak: () => peak,
    async run(_request, use, limits) {
      const i = next++;
      const cap = limits?.maxBudgetUsd ?? Infinity;
      caps.push(cap);
      held.add(i);
      peak = Math.max(
        peak,
        charged + [...held].reduce((a, j) => a + (caps[j] ?? 0), 0),
      );
      await tick();
      const how = end(i);
      const cost = how === "throw" ? 0 : spend(cap);
      held.delete(i);
      charged += cost;
      if (how === "lost") throw new LostRun("lost", paidUsage(cost));
      if (how === "throw") throw new Error("boom");
      return use(fakeRun("yes", paidUsage(cost)));
    },
  };
}

const ENDS = ["lost", "throw"] as const;

describe("execute under maxCostUsd with runs in flight at once", () => {
  it("never hands out caps that, with what was charged, exceed the budget", async () => {
    const port = overlappingPort((cap) => cap);
    await execute(def({ concurrency: 2, maxCostUsd: 1 }), port, plan(4));
    // Guards (P1): the eval-wide ceiling holds across concurrent runs; each
    // in-flight run gets a share, never the whole remaining budget.
    expect(port.peak()).toBeLessThanOrEqual(1 + 1e-9);
    expect(port.caps.length).toBeGreaterThanOrEqual(2);
  });

  it("releases a run's share when it ends lost or throwing, so later runs still get budget", async () => {
    // Run 0 is lost after spending 0.1; run 1 throws before it spent anything.
    const port = overlappingPort(
      (cap) => Math.min(cap, 0.1),
      (i) => ENDS[i] ?? "ok",
    );
    const out = await execute(
      def({ concurrency: 2, maxCostUsd: 1 }),
      port,
      plan(4),
    );
    // Guards: an ended run's hold is returned; only its real cost stays charged.
    expect(port.caps).toHaveLength(4);
    expect(port.peak()).toBeLessThanOrEqual(1 + 1e-9);
    expect(out.map((o) => o.kind)).toEqual([
      "errored",
      "errored",
      "scored",
      "scored",
    ]);
  });

  it("gives a single run at a time the whole budget not yet charged", async () => {
    const port = overlappingPort(() => 0.25);
    await execute(def({ maxCostUsd: 1 }), port, plan(3));
    // Guards: concurrency 1 keeps runEval's cap, the budget not yet charged.
    expect(port.caps).toEqual([1, 0.75, 0.5]);
  });
});
