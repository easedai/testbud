/**
 * `testbud eval --harness=claude-code` runs a six-concept eval file, the
 * `claude` binary a fake that prints the one result object `claude -p
 * --output-format json` prints. The cases are the shared ones
 * (`src/testing/eval-kit-cli.test-support.ts`).
 */
import { describe, expect, it } from "vitest";

import {
  DIST_DIR,
  kitCliCases,
  locksIn,
  runEvalFile,
  type KitCliFake,
} from "../../testing/eval-kit-cli.test-support.js";
import { claudeCodeAdapter } from "./adapter.js";
import { INCOMPLETE_EXIT_CODE } from "../../eval-outcome.js";

/** The `init` event every Claude Code stream opens with. */
const INIT = JSON.stringify({ type: "system", subtype: "init", tools: [] });

/** The `result` Claude Code prints for a request the API answered with 429. */
const RATE_LIMITED = JSON.stringify({
  type: "result",
  subtype: "success",
  is_error: true,
  duration_api_ms: 0,
  num_turns: 1,
  result: "API Error: 429 rate_limit_error",
  total_cost_usd: 0,
  usage: { input_tokens: 0, output_tokens: 0 },
  api_error_status: 429,
  api_error_type: "rate_limit_error",
});

const FAKE: KitCliFake = {
  adapter: claudeCodeAdapter,
  script:
    `if (process.argv.includes("--version")) { console.log("9.9.9 (Claude Code)"); process.exit(0); }\n` +
    `if (process.env.FAKE_ERROR) { console.log(JSON.stringify(${INIT})); console.log(JSON.stringify(${RATE_LIMITED})); process.exit(1); }\n` +
    `const result = process.env.FAKE_REPLY ?? "";\n` +
    `console.log(JSON.stringify({ type: "result", result, num_turns: 1 }));\n`,
  env: {},
};

describe("`testbud eval` runs the six-concept form on Claude Code", () => {
  kitCliCases(FAKE);
});

/**
 * A should-not-fire gate over the trigger-rate battery. Claude Code only:
 * the battery stubs skill bodies, which Codex refuses before any run.
 */
const SHOULD_NOT_FIRE =
  `import { defineEval, triggerRate } from "${DIST_DIR}/entries/eval.js";\n` +
  `export default defineEval({\n` +
  `  ...triggerRate({ plugin: "./plugin", skill: "me:greet", prompts: ["say hi to the team"], irrelevant: ["sum 2 and 3", "list the files here"] }),\n` +
  `  name: "greet-stays-quiet",\n` +
  `  trials: 2,\n` +
  `  model: "sonnet",\n` +
  `  env: { kind: "local", inherit: "all", reason: "test: a fake agent on PATH" },\n` +
  `  assert: (r) => [r.falsePositiveRate.atMost(0.1, (v) => v.rate)],\n` +
  `});\n`;

const PLUGIN = {
  "plugin/.claude-plugin/plugin.json": JSON.stringify({ name: "me" }),
  "plugin/skills/greet/SKILL.md":
    "---\nname: greet\ndescription: Greets the team when asked to say hi.\n---\nSay hi.\n",
};

describe("a rate-limited Claude Code run in a trigger-rate eval", () => {
  it("is lost: the eval ends incomplete and --update records no lock", () => {
    const over = { env: { FAKE_ERROR: "1" }, files: PLUGIN };
    const r = runEvalFile(FAKE, SHOULD_NOT_FIRE, over);
    // Guards (P0): "did not fire" read off a 429 passes a should-not gate on nothing.
    expect(r.status, r.out).toBe(INCOMPLETE_EXIT_CODE);
    expect(r.out).toMatch(/incomplete/);
    const u = runEvalFile(FAKE, SHOULD_NOT_FIRE, {
      ...over,
      args: ["--update"],
    });
    // Guards (P0): no lock, so --check has nothing to replay green.
    expect(u.status, u.out).toBe(INCOMPLETE_EXIT_CODE);
    expect(locksIn(u.dir)).toEqual([]);
  });
});
