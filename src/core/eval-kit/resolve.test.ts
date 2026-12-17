/**
 * A request is resolved once, in one order: the request, the eval's `model`,
 * the battery's `defaultModel`, the harness's default. A harness that picks
 * its own model fills none and refuses one the eval names.
 */
import { describe, expect, it } from "vitest";
import type { RunDefaults } from "../live-driver.js";
import { evalModel, resolveRequest } from "./resolve.js";

const PASSED: RunDefaults = {
  model: { kind: "passed", model: "harness-default" },
  tools: ["T"],
  timeoutMs: 10,
};

const PICKS: RunDefaults = {
  model: { kind: "harness-picks", why: "its config names one" },
  tools: [],
  timeoutMs: 20,
};

const resolved = (
  request: Parameters<typeof resolveRequest>[0],
  def: Parameters<typeof resolveRequest>[1],
  defaults: RunDefaults = PASSED,
) => resolveRequest(request, def, { harness: "h", defaults });

describe("resolveRequest", () => {
  it.each([
    {
      who: "the request's",
      req: { model: "r" },
      def: { model: "m", defaultModel: "d" },
      model: "r",
    },
    {
      who: "the eval's",
      req: {},
      def: { model: "m", defaultModel: "d" },
      model: "m",
    },
    { who: "the battery's", req: {}, def: { defaultModel: "d" }, model: "d" },
    { who: "the harness's", req: {}, def: {}, model: "harness-default" },
  ])("runs on $who model when it is the first named", ({ req, def, model }) => {
    // Guards: the precedence request > model > defaultModel > harness default.
    expect(resolved({ prompt: "p", ...req }, def)).toMatchObject({ model });
  });

  it("fills tools, timeout and effort, and keeps what the request names", () => {
    // Guards: the lock hashes what the run gets, not the gaps the task left.
    expect(resolved({ prompt: "p" }, { effort: "high" })).toMatchObject({
      tools: ["T"],
      timeoutMs: 10,
      effort: "high",
    });
    expect(
      resolved({ prompt: "p", tools: [], timeoutMs: 5, effort: 1 }, {}),
    ).toMatchObject({ tools: [], timeoutMs: 5, effort: 1 });
  });

  it("fills no model where the harness picks its own, and ignores a battery's", () => {
    const r = resolved({ prompt: "p" }, { defaultModel: "d" }, PICKS);
    // Guards: a lock on such a harness never claims a model the run did not use.
    expect("model" in r).toBe(false);
    expect(r).toMatchObject({ timeoutMs: 20 });
  });

  it.each([
    ["the eval", {}, { model: "m" }],
    ["the request", { model: "r" }, {}],
  ])(
    "refuses a model %s names where the harness picks its own",
    (_who, req, def) => {
      const r = resolved({ prompt: "p", ...req }, def, PICKS);
      // Guards: a model name that would change nothing is refused, not ignored.
      expect("why" in r && r.why).toMatch(/its config names one/);
    },
  );
});

describe("evalModel", () => {
  it("is the eval's own model, else its battery's, else the harness's; none where the harness picks", () => {
    // Guards: the lock key names the model the eval runs on.
    expect(evalModel({ model: "m", defaultModel: "d" }, PASSED)).toBe("m");
    expect(evalModel({ defaultModel: "d" }, PASSED)).toBe("d");
    expect(evalModel({}, PASSED)).toBe("harness-default");
    expect(evalModel({ model: "m" }, PICKS)).toBeUndefined();
  });
});
