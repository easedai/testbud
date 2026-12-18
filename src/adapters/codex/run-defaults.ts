/**
 * What a Codex run gets when neither its request nor its eval names it
 * (`HarnessLiveDriver.runDefaults`). `codexEvalRunner` passes no `-m` and no
 * tool list: Codex runs on the model and tools its own config names, so a
 * model an eval names is refused rather than silently ignored.
 */
import type { RunDefaults } from "../../entries/harness/kit.js";

/** The Codex live driver's run defaults. */
export const codexRunDefaults: RunDefaults = {
  model: {
    kind: "harness-picks",
    why: "`codex exec` runs on the model its own config names, and testbud passes none",
  },
  tools: [],
  timeoutMs: 240_000,
};
