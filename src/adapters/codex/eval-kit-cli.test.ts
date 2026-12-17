/**
 * `testbud eval --harness=codex` runs a six-concept eval file, the `codex`
 * binary a fake that prints the JSONL `codex exec --json` prints: an agent
 * message and the turn's usage. Codex runs unconfined here, so the eval's
 * opt-out is joined by the Codex gate's own variable. The cases are the
 * shared ones (`src/testing/eval-kit-cli.test-support.ts`).
 */
import { describe } from "vitest";

import { kitCliCases } from "../../testing/eval-kit-cli.test-support.js";
import { codexAdapter } from "./adapter.js";
import { CODEX_EVAL_UNCONFINED_ENV } from "./eval-gate.io.js";

const message = `{ type: "item.completed", item: { id: "item_1", type: "agent_message", text } }`;
const failed = `{ type: "turn.failed", error: { message: "stream error: 429 Too Many Requests" } }`;
const usage = `{ type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } }`;

describe("`testbud eval` runs the six-concept form on Codex", () => {
  kitCliCases({
    adapter: codexAdapter,
    script:
      `if (process.argv.includes("--version")) { console.log("codex-cli 9.9.9"); process.exit(0); }\n` +
      `if (process.env.FAKE_ERROR) { console.log(JSON.stringify(${failed})); process.exit(1); }\n` +
      `const text = process.env.FAKE_REPLY ?? "";\n` +
      `console.log(JSON.stringify(${message}));\n` +
      `console.log(JSON.stringify(${usage}));\n`,
    // CI sets TESTBUD_EXPECT_SANDBOX=1, which refuses an unconfined Codex eval
    // even with the opt-out; this fake runs unconfined on purpose.
    env: {
      [CODEX_EVAL_UNCONFINED_ENV]: "test: a fake codex on PATH",
      TESTBUD_EXPECT_SANDBOX: "",
    },
  });
});
