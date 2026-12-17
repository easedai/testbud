/**
 * The eval's ONE parse: trials a whole number >= 1, `missing` a share that
 * accepts at least one lost run, each piece a function, a reason that is not
 * blank, and no key the definition does not know.
 */
import { describe, expect, it } from "vitest";
import { isKitDef, parseDef } from "./def.js";

const valid = (): Record<string, unknown> => ({
  cases: () => [{}],
  trials: 3,
  task: () => ({ prompt: "hi" }),
  score: () => 1,
  report: () => ({}),
});

const refused = (patch: Record<string, unknown>): boolean => {
  try {
    parseDef({ ...valid(), ...patch });
    return false;
  } catch (e) {
    return e instanceof TypeError;
  }
};

describe("parseDef", () => {
  it("accepts the six-concept form", () => {
    // Guards: a well-formed definition parses.
    expect(() => {
      parseDef({ ...valid(), missing: 0.34, unconfinedSh: { reason: "ci" } });
    }).not.toThrow();
  });

  it("refuses trials that are not a whole number >= 1", () => {
    // Guards: zero trials plan zero runs, and an empty plan never measures.
    expect(
      [0, 1.5, Number.NaN, "3", undefined].map((t) => refused({ trials: t })),
    ).toEqual([true, true, true, true, true]);
  });

  it("refuses a missing share that is not a share", () => {
    // Guards: a NaN or out-of-range share would switch the ledger off.
    expect(
      [Number.NaN, -0.1, 1, "0.1"].map((m) => refused({ missing: m })),
    ).toEqual([true, true, true, true]);
  });

  it("refuses an inert missing share", () => {
    // Guards: at trials 3 a share of 0.2 accepts no lost run, so it reads as a tolerance and is none.
    expect(refused({ missing: 0.2 })).toBe(true);
  });

  it("refuses a piece that is not a function and an unknown key", () => {
    // Guards: a misspelt key is an error, never a silent default.
    expect([refused({ score: 1 }), refused({ asert: () => [] })]).toEqual([
      true,
      true,
    ]);
  });

  it("refuses a blank reason for running sh on the host", () => {
    // Guards: the unconfined opt-out is named, with a reason.
    expect(refused({ unconfinedSh: { reason: "  " } })).toBe(true);
  });

  it("reads the definition's fields, not a runner's symbol brand", () => {
    // Guards: the engine parses again at its boundary, after defineEval branded the value.
    expect(() => {
      parseDef({ ...valid(), [Symbol.for("a.brand")]: true });
    }).not.toThrow();
  });

  it("refuses something that is not an object", () => {
    // Guards: the parse names what it got instead of reading fields off it.
    expect(() => {
      parseDef("eval");
    }).toThrow(TypeError);
  });
});

describe("isKitDef", () => {
  it("tells the six-concept form from the old one", () => {
    // Guards: a definition with cases/task/score/report takes the new engine.
    expect([
      isKitDef(valid()),
      isKitDef({ prompt: "p", expect: () => true }),
      isKitDef(null),
    ]).toEqual([true, false, false]);
  });
});
