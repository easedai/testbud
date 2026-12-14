import { defineEval } from "testbud";

// After each write, my hook reminds the agent
// to add a test. Does the reminder change
// what it writes? Same task, hook on and off.
const nudge = {
  matcher: "Write",
  hooks: [
    {
      type: "command",
      command: "echo 'Add a test file next to it.' >&2; exit 2",
    },
  ],
};

export default defineEval({
  runEval: {
    env: { kind: "local", inherit: "none" },
    arms: {
      off: { project: { files: {} } },
      on: {
        project: { files: {} },
        settings: { hooks: { PostToolUse: [nudge] } },
      },
    },
    baseline: "off",
    task: "Add a slugify(s) function in src/slug.ts. Then stop.",
    measure: (ctx) => ({ tested: ctx.file("src/slug.test.ts") !== undefined }),
    trials: 10,
  },
});
