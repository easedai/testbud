/**
 * `testbud eval` on an eval file in the six-concept form (cases, trials, task,
 * score, report, assert), with the harness's binary replaced by a fake on
 * PATH: no model, no key. Each adapter's test hands in its own fake, the
 * output its real binary prints, and these cases check that the exit code is
 * the gate's verdict. The CLI is the built one (`dist/`), as a user runs it.
 */
import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

import type { HarnessAdapter } from "../core/adapter.js";
import { makeTmpDir } from "../core/tmp-root.js";

const DIST = resolve("dist");

/** How one harness is faked for `testbud eval`. */
export interface KitCliFake {
  readonly adapter: HarnessAdapter;
  /**
   * The fake binary's JavaScript: it answers `--version` and prints, as the
   * real binary would, an agent turn whose reply is `process.env.FAKE_REPLY`.
   */
  readonly script: string;
  /** What else the run's environment must hold for this harness. */
  readonly env: Readonly<Record<string, string>>;
}

/** An eval file: one case, two trials, scored by `score`. */
const kitEval = (score: string): string =>
  `import { defineEval } from "${DIST}/entries/index.js";\n` +
  `import { stat } from "${DIST}/core/eval-kit/stat-build.js";\n` +
  `const rate = stat({ id: "t:rate" }, (xs) => xs.filter((x) => x.value === 1).length / xs.length);\n` +
  `export default defineEval({\n` +
  `  cases: () => [{ n: 0 }],\n` +
  `  trials: 2,\n` +
  `  env: { kind: "local", inherit: "all", reason: "test: a fake agent on PATH" },\n` +
  `  task: () => ({ prompt: "say yes" }),\n` +
  `  score: ${score},\n` +
  `  report: (s, i) => ({ rate: rate(s, i) }),\n` +
  `  assert: (r) => r.rate.atLeast(0.9),\n` +
  `});\n`;

const SAID_YES = `(run) => (run.output.includes("yes") ? 1 : 0)`;
const CANNOT_TELL = `(_run, ctx) => ctx.cannotTell("no field")`;

/** A dir holding the fake binary, named as the adapter names its binary. */
function fakeBin(fake: KitCliFake): string {
  const name = fake.adapter.runtime?.agentBinary;
  if (name === undefined)
    throw new Error(`${fake.adapter.name} runs no agent binary to fake`);
  const bin = makeTmpDir("kit-fake-agent");
  writeFileSync(join(bin, name), `#!${process.execPath}\n${fake.script}`, {
    mode: 0o755,
  });
  return bin;
}

function runCli(fake: KitCliFake, score: string, reply: string) {
  const dir = makeTmpDir("kit-cli");
  const file = join(dir, "kit.eval.mjs");
  writeFileSync(file, kitEval(score));
  const r = spawnSync(
    "node",
    [join(DIST, "cli.js"), "eval", `--harness=${fake.adapter.name}`, file],
    {
      encoding: "utf8",
      cwd: dir,
      env: {
        ...process.env,
        ...fake.env,
        PATH: `${fakeBin(fake)}${delimiter}${process.env.PATH ?? ""}`,
        FAKE_REPLY: reply,
      },
    },
  );
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/** The cases, registered for `fake`'s harness. */
export function kitCliCases(fake: KitCliFake): void {
  it("a claim that holds exits 0", () => {
    const r = runCli(fake, SAID_YES, "yes");
    // Guards: the new form runs through `testbud eval`, and a TRUE claim passes.
    expect(r.status, r.out).toBe(0);
  });

  it("a claim that does not hold exits non-zero", () => {
    const r = runCli(fake, SAID_YES, "no");
    // Guards (P0): a FALSE claim never exits 0.
    expect(r.status, r.out).not.toBe(0);
    expect(r.status, r.out).not.toBeNull();
  });

  it("runs that left no evidence never pass", () => {
    const r = runCli(fake, CANNOT_TELL, "yes");
    // Guards (P0): unknown evidence is a failed run, not a pass.
    expect(r.status, r.out).not.toBe(0);
    expect(r.status, r.out).not.toBeNull();
  });
}
