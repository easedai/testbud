import { assertChecks, check, runHarnessTest } from "testbud";
import { claudeCodeAdapter } from "testbud/harness/claude-code";

// Did my CLAUDE.md reach the model?
// The real claude CLI loads it, and a
// scripted model answers.
const rule = "Start every commit subject with [APP-417].";
const run = await runHarnessTest(claudeCodeAdapter, {
  project: { files: { "CLAUDE.md": rule } },
  prompt: "hi",
  model: [{ text: "ok" }],
});

// fails CI the day the file stops loading
assertChecks(run, [check.received(rule)]);
