/**
 * The Claude Code live driver's `skillId`: the id a fire carries on this
 * harness, which the six-concept eval's planner reads before any run.
 */
import { expect, test } from "vitest";

import { claudeCodeLiveDriver } from "../../eval.js";

test("skillId spells a plugin's skill as firedFor matches it", () => {
  // Guards (P0): a skill id the planner spells differently from a fire never matches one.
  expect(claudeCodeLiveDriver.skillId?.("foo", { name: "myplugin" })).toBe(
    "myplugin:foo",
  );
  expect(claudeCodeLiveDriver.skillId?.("foo", { name: null })).toBe("foo");
});
