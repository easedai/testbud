/**
 * `testbud eval --harness=claude-code` runs a six-concept eval file, the
 * `claude` binary a fake that prints the one result object `claude -p
 * --output-format json` prints. The cases are the shared ones
 * (`src/testing/eval-kit-cli.test-support.ts`).
 */
import { describe } from "vitest";

import { kitCliCases } from "../../testing/eval-kit-cli.test-support.js";
import { claudeCodeAdapter } from "./adapter.js";

describe("`testbud eval` runs the six-concept form on Claude Code", () => {
  kitCliCases({
    adapter: claudeCodeAdapter,
    script:
      `if (process.argv.includes("--version")) { console.log("9.9.9 (Claude Code)"); process.exit(0); }\n` +
      `const result = process.env.FAKE_REPLY ?? "";\n` +
      `console.log(JSON.stringify({ type: "result", result, num_turns: 1 }));\n`,
    env: {},
  });
});
