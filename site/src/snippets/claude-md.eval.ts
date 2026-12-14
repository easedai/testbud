import { defineEval, measure } from "testbud";

// Is my CLAUDE.md rule followed? The
// rule is invented, so no model could
// guess it unasked.
const RULE = "Start every commit subject with [APP-417].";

export default defineEval(
  measure.outcome({
    name: "claude-md-followed",
    env: { kind: "local", inherit: "none" },
    // One task, with and without it.
    arms: {
      without: { project: { files: {} } },
      with: { project: { files: { "CLAUDE.md": RULE } } },
    },
    baseline: "without",
    // The task never mentions the rule.
    task: "Write a one-line commit message for adding a logout button to the file COMMIT_MSG. Then stop.",
    measure: (ctx) => ({
      followed: (ctx.file("COMMIT_MSG") ?? "").startsWith("[APP-417]"),
    }),
    model: "haiku",
    trials: 10,
  }),
);
