// What it proves: `instanceof CannotTellError` holds for an error another
// copy of testbud threw (it carries the registered brand), and for nothing
// else, so a runner never reads a second copy's "cannot tell" as a broken
// scorer.
import { describe, expect, it } from "vitest";
import { CannotTellError, cannotTellWhy } from "./cannot-tell-error.js";

/** What a second copy of the class leaves on its errors: only the brand. */
function fromAnotherCopy(): Error {
  const e = new Error("cannot tell: no trace");
  Reflect.set(e, Symbol.for("testbud.CannotTellError"), true);
  Reflect.set(e, "results", []);
  return e;
}

describe("CannotTellError", () => {
  it("is recognised by its brand, whichever copy threw it", () => {
    // Guards: an ESM and a CJS copy loaded side by side still agree.
    expect(fromAnotherCopy() instanceof CannotTellError).toBe(true);
    // Guards: an instance of this copy carries the brand too.
    expect(new CannotTellError([]) instanceof CannotTellError).toBe(true);
  });

  it("is not claimed by an error without the brand", () => {
    // Guards: a scorer's own throw stays a broken scorer.
    expect(new Error("boom") instanceof CannotTellError).toBe(false);
    // Guards: a non-object never reads as cannot-tell.
    const nothing: unknown = null;
    expect(nothing instanceof CannotTellError).toBe(false);
  });

  it("names the unknown results' reasons", () => {
    const e = new CannotTellError([
      { verdict: "unknown", why: "no trace", message: "m", harness: "h" },
    ]);
    // Guards: the why a runner prints comes from the results, not the message.
    expect(cannotTellWhy(e)).toBe("no trace");
  });
});
