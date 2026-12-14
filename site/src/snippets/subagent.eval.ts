import { check, defineEval, measure } from "testbud";

// Asked to review, does the model hand
// the work to my code-reviewer
// subagent, and
// does the subagent read the file?
export default defineEval(
  measure.outcome({
    env: { kind: "local", inherit: "none" },
    extensions: [{ kind: "plugin", dir: "./plugins/my-plugin" }],
    project: { files: { "app.js": "const add = (a, b) => a - b;" } },
    task: "Use your code-reviewer subagent to review app.js.",
    checks: [check.subagent("code-reviewer", [check.tool("Read")])],
    trials: 3,
  }),
);
