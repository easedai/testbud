/**
 * The plan refuses before any run spends: a task result that is not a
 * RunRequest, a case the engine cannot copy, and a skill the scorer checks
 * that no planned plugin loads.
 */
import { describe, expect, it } from "vitest";
import { cannotTell } from "./cannot-tell.js";
import { aggregator, scorer, type EvalDef } from "./def.js";
import { callUntyped, fakeIo } from "./fake-run.test-support.js";
import { plan, skillRefs } from "./plan.js";

const keySchema = {
  "~standard": {
    version: 1 as const,
    vendor: "test",
    validate: (value: unknown) => ({ value }),
  },
};

const def = (
  patch: Partial<EvalDef<{ n: number }, number, object>> = {},
): EvalDef<{ n: number }, number, object> => ({
  cases: () => [{ n: 1 }, { n: 2 }],
  trials: 2,
  task: (c) => ({ prompt: `case ${String(c.n)}`, plugin: "./plug" }),
  score: () => 1,
  report: () => ({}),
  ...patch,
});

describe("plan refuses a case the lock cannot hash", () => {
  it.each([
    ["NaN", { n: 1, x: Number.NaN }, "cases[0].x"],
    ["a function", { n: 1, f: cannotTell }, "cases[0].f"],
    ["a class instance", { n: 1, at: new Date(0) }, "cases[0].at"],
    ["a nested Infinity", { n: 1, deep: [0, Infinity] }, "cases[0].deep[1]"],
  ])("refuses a case holding %s, naming its path", (_what, bad, path) => {
    const p = callUntyped(plan, def({ cases: () => [bad] }), fakeIo());
    const why =
      typeof p === "object" && p !== null && "why" in p ? String(p.why) : "";
    // Guards (P0): a case the lock cannot hash faithfully is refused before a run, by where it is.
    expect(why).toContain(path);
  });
});

describe("plan", () => {
  it("decodes one request per case and copies the cases", () => {
    const cases = [{ n: 1 }];
    const p = plan(def({ cases: () => cases }), fakeIo());
    // Guards: the engine plans over its own copy, so the caller cannot change a case mid-run.
    expect("plan" in p && p.plan.cases).toEqual(cases);
    expect("plan" in p && p.plan.cases[0] !== cases[0]).toBe(true);
  });

  it("refuses a task result with a key a RunRequest does not have", () => {
    const typo = { prompt: "p", promt: "typo" };
    const p = plan(
      def({
        task: () => typo,
      }),
      fakeIo(),
    );
    // Guards: a misspelt request key is refused before the run, not ignored by it.
    expect("why" in p).toBe(true);
  });

  it("refuses a task result with no prompt", () => {
    const r = callUntyped(
      plan,
      { ...def(), task: () => ({ plugin: "./plug" }) },
      fakeIo(),
    );
    // Guards: a request with nothing to ask is refused at plan, before any run.
    expect(typeof r === "object" && r !== null && "why" in r).toBe(true);
  });

  it("refuses a case that holds a function", () => {
    const withFn = { n: 1, f: cannotTell };
    const p = plan(
      def({
        cases: () => [withFn],
      }),
      fakeIo(),
    );
    // Guards: a case is data the engine can copy and encode.
    expect("why" in p).toBe(true);
  });

  it("refuses a checked skill no planned plugin loads", () => {
    const check = (id: string) =>
      scorer(
        {
          id: "t:fired",
          key: { fired: { kind: "skill", id } },
          schema: keySchema,
        },
        () => 1,
      );
    const bad = plan(def({ score: check("plug:gret") }), fakeIo(["greet"]));
    const good = plan(def({ score: check("plug:greet") }), fakeIo(["greet"]));
    // Guards: a check that can never match would read every run as "did not fire".
    expect(["why" in bad, "plan" in good]).toEqual([true, true]);
  });
});

describe("skillRefs", () => {
  it("finds skill ids at any depth of a key", () => {
    // Guards: a nested check.skill reference is checked too.
    expect(
      skillRefs({
        all: [
          { kind: "skill", id: "a:x" },
          { not: { kind: "skill", id: "a:y" } },
        ],
      }),
    ).toEqual(["a:x", "a:y"]);
  });
});

describe("plan refuses a piece the harness cannot serve", () => {
  const target = { harness: "h", capabilities: ["seen"] };
  const needs = (c: string) => ({ id: "t:piece", requires: [c] });

  it.each([
    ["the score", { score: scorer(needs("unseen"), () => 1) }],
    ["the report", { report: aggregator(needs("unseen"), () => ({})) }],
  ])("refuses when %s requires what the harness lacks", (_where, patch) => {
    const p = plan(def(patch), fakeIo(), target);
    // Guards (P1): a requirement the harness lacks stops the eval before a run, naming it.
    expect("why" in p && p.why).toContain("unseen");
  });

  it("plans a piece whose requirements the harness offers", () => {
    const p = plan(
      def({ score: scorer(needs("seen"), () => 1) }),
      fakeIo(),
      target,
    );
    // Guards: a met requirement is not a refusal.
    expect("plan" in p).toBe(true);
  });
});
