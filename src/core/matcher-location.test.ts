/**
 * Where a hook matcher is written (`src/core/matcher-location.ts`): the
 * line comes from the file's JSON structure under its event, and each reason
 * there is no line is its own answer rather than a missing number.
 */
import { describe, expect, it } from "vitest";
import { matcherLocation } from "./matcher-location.js";
import type { ReadOutcome } from "./file-view.js";

const text = (t: string): ReadOutcome => ({ kind: "text", text: t });
const finding = { path: "hooks.json", event: "PreToolUse", matcher: "Wrte" };

/** The 1-based line of the first line of `t` that contains `needle`. */
const lineOf = (t: string, needle: string): number =>
  t.split("\n").findIndex((l) => l.includes(needle)) + 1;

describe("the line of a matcher", () => {
  it("is the line its matcher is written on, under its own event", () => {
    const t = JSON.stringify(
      {
        hooks: {
          PostToolUse: [{ matcher: "Wrte" }],
          PreToolUse: [{ matcher: "Bash" }, { matcher: "Wrte" }],
        },
      },
      null,
      2,
    );
    const pre = t.lastIndexOf('"Wrte"');
    const expected = t.slice(0, pre).split("\n").length;
    // Guards: the same matcher under another event taken for this one.
    expect(lineOf(t, "Wrte")).not.toBe(expected);
    expect(matcherLocation(text(t), finding)).toEqual({
      path: "hooks.json",
      line: { kind: "line", line: expected },
    });
  });

  it("reads the event JSON.parse keeps when a key is written twice", () => {
    const t = [
      "{",
      '  "hooks": {',
      '    "PreToolUse": [{ "matcher": "Wrte" }],',
      '    "PreToolUse": [{ "matcher": "Bash" }, { "matcher": "Wrte" }]',
      "  }",
      "}",
    ].join("\n");
    // Guards: a line from a block the harness never reads.
    expect(matcherLocation(text(t), finding).line).toEqual({
      kind: "line",
      line: 4,
    });
  });
});

describe("why there is no line", () => {
  it("is the read failure when the file cannot be read", () => {
    // Guards: an unreadable file folded into "not found", hiding the cause.
    expect(matcherLocation({ kind: "missing" }, finding).line).toEqual({
      kind: "unread",
      failure: { kind: "missing" },
    });
  });

  it("is not-json for a TOML settings file", () => {
    const toml = '[[hooks.PreToolUse]]\nmatcher = "Wrte"\n';
    // Guards: a position invented in a file JSON cannot read.
    expect(matcherLocation(text(toml), finding).line).toEqual({
      kind: "not-json",
    });
  });

  it.each([
    ["no hooks key", { other: {} }],
    ["hooks is not an object", { hooks: [] }],
    ["no such event", { hooks: { PostToolUse: [{ matcher: "Wrte" }] } }],
    ["the event is not a list", { hooks: { PreToolUse: { matcher: "Wrte" } } }],
    ["the matcher is not there", { hooks: { PreToolUse: [{ matcher: "X" }] } }],
    [
      "the matcher is not a string",
      { hooks: { PreToolUse: [{ matcher: 1 }] } },
    ],
    ["the root is a list", [{ hooks: {} }]],
  ])("is not-found when %s", (_name, json) => {
    // Guards: a line guessed from text the structure does not hold.
    expect(matcherLocation(text(JSON.stringify(json)), finding).line).toEqual({
      kind: "not-found",
    });
  });
});
