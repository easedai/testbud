/**
 * The eval lock against a real `testbud eval` run: a lock recorded with
 * `--update` goes STALE when the eval file, a module it imports, a package it
 * imports, a file its scoring reads or an environment variable it declares
 * changes; and it still REPLAYS when nothing it reads changed — the project
 * moved to another path, only `assert` was edited, or an env var it never
 * declared changed. Model-free: the eval drives a fake `evalDriver`.
 *
 * One `--update` records the lock; each case copies that project, plants one
 * change, and runs `--check` on the copy, so every check also runs at a path
 * other than the one the lock was recorded at.
 */
import { afterAll, beforeAll, describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { runCliInProcess } from "./host/cli-in-process.io.js";

const DIST = resolve(import.meta.dirname, "..", "dist");

function run(
  args: string,
  cwd: string,
  env: Record<string, string | undefined>,
): ReturnType<typeof runCliInProcess> {
  return runCliInProcess(args.split(" "), { cwd, env });
}

/** The fired check: reads a module, a package, a data file and two env vars. */
const FIRED =
  `(trace) => {\n` +
  `    const data = JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8"));\n` +
  `    const loose = process.env.THRESHOLD !== "strict";\n` +
  `    const other = process.env.OTHER_KNOB ?? "";\n` +
  `    return data.fire && label === "A" && depValue === 1 && loose && other.length >= 0 && trace !== undefined;\n` +
  `  }`;

function evalFile(assertBody: string): string {
  return (
    `import { readFileSync } from "node:fs";\n` +
    `import { defineEval } from ${JSON.stringify(join(DIST, "entries/index.js"))};\n` +
    `import { parseClaudeRun } from ${JSON.stringify(join(DIST, "eval.js"))};\n` +
    `import { label } from "./lib/helper.mjs";\n` +
    `import { depValue } from "dep";\n` +
    `const fake = () => Promise.resolve({ code: 0, stdout: JSON.stringify({ type: "result", result: "ok", num_turns: 1 }) });\n` +
    `export default defineEval({\n` +
    `  measureTriggerRate: {\n` +
    `    name: "tracked",\n` +
    `    skillsDir: new URL("./skills", import.meta.url).pathname,\n` +
    `    prompts: ["task A"],\n` +
    `    minPrompts: 1,\n` +
    `    fired: ${FIRED},\n` +
    `    trials: 1,\n` +
    `    model: "claude-sonnet-4-6-20260101",\n` +
    `    spacingSec: 0,\n` +
    `    sandbox: { dangerouslyUnsandboxed: "a fake evalDriver" },\n` +
    `    lock: { env: ["THRESHOLD"] },\n` +
    `  },\n` +
    `  evalDriver: { runner: fake, parse: parseClaudeRun },\n` +
    `  assert: (r) => { ${assertBody} },\n` +
    `});\n`
  );
}

function writeProject(dir: string): void {
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "fixture", private: true }),
  );
  mkdirSync(join(dir, "skills", "greet"), { recursive: true });
  writeFileSync(
    join(dir, "skills", "greet", "SKILL.md"),
    "---\nname: greet\ndescription: greets the user\n---\nhi\n",
  );
  mkdirSync(join(dir, "lib"));
  writeFileSync(join(dir, "lib", "helper.mjs"), `export const label = "A";\n`);
  const dep = join(dir, "node_modules", "dep");
  mkdirSync(dep, { recursive: true });
  writeFileSync(
    join(dep, "package.json"),
    JSON.stringify({
      name: "dep",
      version: "1.0.0",
      type: "module",
      main: "i.js",
    }),
  );
  writeFileSync(join(dep, "i.js"), `export const depValue = 1;\n`);
  writeFileSync(join(dir, "data.json"), `{ "fire": true }\n`);
  writeFileSync(
    join(dir, "x.eval.mjs"),
    evalFile(`if (r.n < 1) throw new Error("no runs");`),
  );
}

/** The env every run starts from: the declared var set, the undeclared one unset. */
const ENV = { THRESHOLD: "loose", OTHER_KNOB: undefined };

let root = "";
let recorded = "";
let copies = 0;

/** A copy of the recorded project at a new path, with `plant` applied, then `--check`. */
async function checkAfter(
  plant: (dir: string) => void,
  env: Record<string, string | undefined> = ENV,
): Promise<{ readonly exitCode: number; readonly out: string }> {
  copies += 1;
  const dir = join(root, `copy-${String(copies)}`);
  cpSync(recorded, dir, { recursive: true, verbatimSymlinks: true });
  plant(dir);
  const r = await run("eval --check x.eval.mjs", dir, env);
  return { exitCode: r.exitCode, out: r.stdout + r.stderr };
}

function edit(path: string, from: string, to: string): void {
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(from), `${path} holds ${from}`);
  writeFileSync(path, text.replace(from, to));
}

/** One planted change per input kind, and the lock key a stale message must name. */
const STALE: readonly {
  readonly what: string;
  readonly names: string;
  readonly plant: (dir: string) => void;
  readonly env?: Record<string, string | undefined>;
}[] = [
  {
    what: "the eval file's scoring code",
    names: "x.eval.mjs",
    plant: (dir) => {
      edit(join(dir, "x.eval.mjs"), `label === "A"`, `label !== "B"`);
    },
  },
  {
    what: "a module the eval imports",
    names: "lib/helper.mjs",
    plant: (dir) => {
      edit(join(dir, "lib", "helper.mjs"), `"A"`, `"B"`);
    },
  },
  {
    what: "a package the eval imports",
    names: "dep@1.0.0",
    plant: (dir) => {
      edit(join(dir, "node_modules", "dep", "i.js"), "= 1", "= 2");
    },
  },
  {
    what: "a file its scoring reads",
    names: "data.json",
    plant: (dir) => {
      edit(join(dir, "data.json"), "true", "false");
    },
  },
  {
    what: "an env var it declares",
    names: "THRESHOLD",
    plant: () => undefined,
    env: { ...ENV, THRESHOLD: "strict" },
  },
];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "testbud-lock-tracking-"));
  recorded = join(root, "recorded");
  mkdirSync(recorded);
  writeProject(recorded);
  const up = await run("eval --update x.eval.mjs", recorded, ENV);
  assert.equal(up.exitCode, 0, up.stdout + up.stderr);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("eval lock: replays when nothing it reads changed", () => {
  it("at another path", async () => {
    const r = await checkAfter(() => undefined);
    // Guards: a moved checkout (CI's path is not the laptop's) is not a change.
    assert.equal(r.exitCode, 0, r.out);
  });

  it("when only `assert` changed", async () => {
    const r = await checkAfter((dir) => {
      writeFileSync(
        join(dir, "x.eval.mjs"),
        evalFile(`if (r.n < 2) throw new Error("want two");`),
      );
    });
    // Guards: assert re-runs on the replayed report, so its edit is not an input.
    // The new threshold fails the replayed report — proof it replayed, not re-ran.
    assert.equal(r.exitCode, 1, r.out);
    assert.ok(r.out.includes("want two"), r.out);
    assert.ok(!r.out.includes("STALE"), r.out);
  });

  it("when an env var it never declared changed, and says it was read", async () => {
    const r = await checkAfter(() => undefined, {
      ...ENV,
      OTHER_KNOB: "changed",
    });
    // Guards: an undeclared read is a warning, never a stale lock.
    assert.equal(r.exitCode, 0, r.out);
    assert.ok(r.out.includes("OTHER_KNOB"), r.out);
  });
});

describe("eval lock: goes stale when what it reads changed", () => {
  for (const c of STALE) {
    it(c.what, async () => {
      const r = await checkAfter(c.plant, c.env);
      // Guards: the P0 — a changed input must never replay the old result.
      assert.equal(r.exitCode, 1, r.out);
      assert.ok(r.out.includes("STALE"), r.out);
      assert.ok(r.out.includes(c.names), r.out);
    });
  }
});
