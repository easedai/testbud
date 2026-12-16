/**
 * The engine end to end over a fake run port: plan → score → ledger → reduce
 * → gate. Its one promise is checked from every side: missing evidence never
 * becomes a number or a pass, and every run it started is on the bill.
 */
import { describe, expect, it } from "vitest";
import type { EvalDef } from "./def.js";
import { runKitEval } from "./engine.js";
import {
  fakeIo,
  fakePort,
  fakeRun,
  paidUsage,
  silentUsage,
} from "./fake-run.test-support.js";
import type { Run, RunRequest } from "./run.js";
import type { EngineSamples, ReduceInput } from "./samples.js";
import { stat } from "./stat-build.js";
import type { Stat } from "./stat.js";

interface Case {
  readonly n: number;
}
interface Report {
  readonly rate: Stat<number>;
}

const rate = stat<number, number, Case>(
  { id: "t:rate" },
  (xs) => xs.filter((x) => x.value === 1).length / xs.length,
);

const report = (s: EngineSamples<Case, number>, i: ReduceInput): Report => ({
  rate: rate(s, i),
});

const def = (
  patch: Partial<EvalDef<Case, number, Report>> = {},
): EvalDef<Case, number, Report> => ({
  cases: () => [{ n: 0 }, { n: 1 }],
  trials: 2,
  task: (c) => ({ prompt: `case ${String(c.n)}` }),
  score: (run) => (run.output === "yes" ? 1 : 0),
  report,
  assert: (r) => r.rate.atLeast(0.9),
  ...patch,
});

const run = (
  d: EvalDef<Case, number, Report>,
  reply: (request: RunRequest) => Run = () => fakeRun("yes"),
) => {
  const port = fakePort(reply);
  return { port, outcome: runKitEval(d, { port, io: fakeIo() }) };
};

describe("runKitEval", () => {
  it("passes when every run left evidence and the claim holds", async () => {
    const { port, outcome } = run(def());
    // Guards: the one path to a pass is a TRUE claim over measured statistics.
    expect((await outcome).kind).toBe("passed");
    expect(port.ran).toHaveLength(4);
  });

  it("fails a claim that does not hold, keeping the report", async () => {
    const { outcome } = run(def(), () => fakeRun("no"));
    const o = await outcome;
    // Guards: a FALSE claim fails, and the report is still there to read.
    expect(o.kind).toBe("failed");
    expect(o.kind === "failed" && o.report !== undefined).toBe(true);
  });

  it("is measured, never passed, with no assert", async () => {
    const { outcome } = run(def({ assert: undefined }));
    // Guards: an eval without a gate reports; it never claims to have passed.
    expect((await outcome).kind).toBe("measured");
  });
});

describe("runKitEval and lost runs", () => {
  it("is incomplete when runs cannot tell, whatever the statistics say", async () => {
    const { outcome } = run(
      def({ score: (_run, ctx) => ctx.cannotTell("no field") }),
    );
    // Guards: "cannot tell" never becomes a pass: the ledger stops the eval before the gate.
    expect((await outcome).kind).toBe("incomplete");
  });

  it("is incomplete when one case lost its runs, even if the others pass", async () => {
    const { outcome } = run(
      def({
        trials: 2,
        missing: 0.5,
        score: (_run, ctx) =>
          ctx.case.n === 1 ? ctx.cannotTell("no field") : 1,
      }),
    );
    // Guards: per case, not pooled: case 1 lost both of its runs.
    expect((await outcome).kind).toBe("incomplete");
  });

  it("accepts lost runs within the declared share, and still gates", async () => {
    const { outcome } = run(
      def({
        missing: 0.5,
        score: (_run, ctx) => (ctx.trial === 1 ? ctx.cannotTell("flaky") : 1),
      }),
    );
    // Guards: a declared share is a tolerance the engine honours by name.
    expect((await outcome).kind).toBe("passed");
  });

  it("treats a score that is not evidence as a lost run", async () => {
    const { outcome } = run(def({ score: () => Number.NaN }));
    // Guards: NaN is never a score.
    expect((await outcome).kind).toBe("incomplete");
  });

  it("treats a scorer that throws as a lost run", async () => {
    const { outcome } = run(
      def({
        score: () => {
          throw new Error("bad scorer");
        },
      }),
    );
    // Guards: a scorer's exception is an errored run, never a skipped one.
    expect((await outcome).kind).toBe("incomplete");
  });

  it("does not pass over no case", async () => {
    const { port, outcome } = run(def({ cases: () => [] }));
    // Guards: an empty plan has no evidence, so its claim is UNKNOWN.
    expect((await outcome).kind).toBe("failed");
    expect(port.ran).toHaveLength(0);
  });
});

describe("the bill", () => {
  it("counts unreported cost as unreported, never as 0", async () => {
    const { outcome } = run(def(), (request) =>
      fakeRun(
        "yes",
        request.prompt === "case 0" ? paidUsage(0.25) : silentUsage(),
      ),
    );
    const o = await outcome;
    // Guards: a run whose harness wrote no cost is counted apart, not added as free.
    expect(o.kind === "passed" && o.bill).toMatchObject({
      runs: 4,
      totalCostUsd: 0.5,
      costUnreportedRuns: 2,
      tokensUnreportedRuns: 2,
    });
  });

  it("bills a run that failed to start, with its cost unreported", async () => {
    const port = fakePort(() => {
      throw new Error("no sandbox");
    });
    const o = await runKitEval(def(), { port, io: fakeIo() });
    // Guards: a failed run is on the bill and is evidence of nothing.
    expect(o.kind).toBe("incomplete");
    expect(o.kind === "incomplete" && o.bill.costUnreportedRuns).toBe(4);
  });

  it("stops starting runs once the reported cost reaches maxCostUsd", async () => {
    const { port, outcome } = run(
      def({ cases: () => [{ n: 0 }], trials: 3, maxCostUsd: 1 }),
      () => fakeRun("yes", paidUsage(1)),
    );
    // Guards: the budget stops spending, and the runs it stopped are lost, not passed.
    expect((await outcome).kind).toBe("incomplete");
    expect(port.ran).toHaveLength(1);
  });
});

describe("the report rule", () => {
  it("fails a report with a number outside a Stat", async () => {
    const { outcome } = run(
      def({
        assert: undefined,
        report: (s, i) => Object.assign(report(s, i), { total: 3 }),
      }),
    );
    // Guards: a number no stat() counted the coverage of never reaches a gate or a lock.
    expect((await outcome).kind).toBe("failed");
  });

  it("fails a report that carries the agent's own text", async () => {
    const { outcome } = run(
      def({
        assert: undefined,
        report: (s, i) =>
          Object.assign(report(s, i), {
            note: s.scored.at(0)?.case.n === 0 ? "the agent said yes" : "",
          }),
      }),
      () => fakeRun("the agent said yes"),
    );
    // Guards: a gate over the agent's own words is a gate the agent can write.
    expect((await outcome).kind).toBe("failed");
  });

  it("fails when report throws", async () => {
    const { outcome } = run(
      def({
        report: () => {
          throw new Error("bad report");
        },
      }),
    );
    // Guards: an aggregator's exception fails the eval, never skips the gate.
    expect((await outcome).kind).toBe("failed");
  });
});

describe("before any run", () => {
  it("skips when skipIf says why, and runs nothing", async () => {
    const { port, outcome } = run(def({ skipIf: () => "no key" }));
    // Guards: a skip is loud and spends nothing.
    expect(await outcome).toEqual({ kind: "skipped", why: "no key" });
    expect(port.ran).toHaveLength(0);
  });

  it("refuses a definition that skipped defineEval's parse, and runs nothing", async () => {
    const { port, outcome } = run(def({ trials: 0 }));
    // Guards: the engine parses at its boundary too, for a runner of its own.
    expect((await outcome).kind).toBe("refused");
    expect(port.ran).toHaveLength(0);
  });

  it("refuses a task result that is not a RunRequest, and runs nothing", async () => {
    const typo = { prompt: "p", promt: "typo" };
    const { port, outcome } = run(
      def({
        task: () => typo,
      }),
    );
    // Guards: a bad request is refused at plan time, before anything spends.
    expect((await outcome).kind).toBe("refused");
    expect(port.ran).toHaveLength(0);
  });
});
