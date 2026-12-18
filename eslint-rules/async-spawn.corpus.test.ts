/**
 * The async-spawn fence (`@typescript-eslint/no-restricted-imports` with
 * `NO_ASYNC_SPAWN` in `eslint.config.mjs`), run through the REAL config over
 * planted files: an async child process outside src/host/ is started by
 * `runChild`, which kills the child's group and cuts a grandchild's pipes
 * (testbud#1285). The planted code never exists on disk: `lintText` with a
 * `filePath` classifies it by path, as `./fences.corpus.test.ts` does.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

import { ASYNC_SPAWN_GRANDFATHERED } from "./async-spawn-grandfathered.mjs";

const RULE = "@typescript-eslint/no-restricted-imports";

const eslint = new ESLint({
  overrideConfig: [
    {
      files: ["src/**/*.ts"],
      languageOptions: {
        parserOptions: { projectService: false, project: null },
      },
    },
  ],
  ruleFilter: ({ ruleId }) => ruleId === RULE,
});

/** Whether the fence refuses `code` planted at `path`. */
async function refused(path: string, code: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath: path });
  return (result?.messages ?? []).some(
    (m) => m.ruleId === RULE && m.message.includes("runChild"),
  );
}

describe("an async child process outside the host goes through runChild", () => {
  it.each([
    ["spawn", 'import { spawn } from "node:child_process";'],
    ["exec", 'import { exec } from "node:child_process";'],
    ["execFile", 'import { execFile } from "child_process";'],
    ["fork", 'import { fork } from "node:child_process";'],
    ["the module whole", 'import cp from "node:child_process";'],
    ["the namespace", 'import * as cp from "node:child_process";'],
  ])("refuses %s in app code", async (_what, code) => {
    // Guards (P0, testbud#1285): a spawn that cannot cut a grandchild's pipes hangs past its deadline.
    expect(await refused("src/planted.ts", `${code}\nvoid 0;\n`)).toBe(true);
  });

  it.each([
    ["the domain", "src/core/planted.ts"],
    ["an adapter", "src/adapters/codex/planted.ts"],
    ["a file that may keep Zod", "src/eval.ts"],
  ])("refuses it in %s", async (_where, path) => {
    expect(
      await refused(path, 'import { spawn } from "node:child_process";\n'),
    ).toBe(true);
  });

  it.each([
    [
      "the sync forms",
      "src/planted.ts",
      'import { spawnSync, execFileSync } from "node:child_process";',
    ],
    [
      "the host, which owns the primitive",
      "src/host/planted.io.ts",
      'import { spawn } from "node:child_process";',
    ],
    [
      "a test",
      "src/planted.test.ts",
      'import { spawn } from "node:child_process";',
    ],
    [
      "a grandfathered file",
      "src/core/mcp.ts",
      'import { spawn } from "node:child_process";',
    ],
  ])("allows %s", async (_what, path, code) => {
    // Guards: foreign work passes — the fence is about async spawns in shipped code only.
    expect(await refused(path, `${code}\nvoid 0;\n`)).toBe(false);
  });

  it("src/eval.ts, as it stands, starts no async child process itself", async () => {
    const path = "src/eval.ts";
    const code = readFileSync(join(import.meta.dirname, "..", path), "utf8");
    // Guards (testbud#1285): the unsandboxed trial's spawn is runChild's, so a grandchild cannot hold it open.
    expect(await refused(path, code)).toBe(false);
  });

  it("the grandfathered list holds only real files", () => {
    // Guards: a moved or deleted file leaves the list, so it only shrinks.
    expect(
      ASYNC_SPAWN_GRANDFATHERED.filter(
        (path) => !existsSync(join(import.meta.dirname, "..", path)),
      ),
    ).toEqual([]);
  });
});
