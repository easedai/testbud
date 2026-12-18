/**
 * The rescue for a bare `testbud` specifier (`./self-resolve.mts`), run through
 * Node's real resolver and the hook the runner registers, from a directory
 * where `testbud` is not installed: an `import` gets the package's ES door,
 * never the CommonJS one, and a subpath the package does not export keeps
 * Node's own error.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const HOOK = pathToFileURL(join(ROOT, "dist", "harness-resolve-hooks.mjs"));

/** `import.meta.resolve(specifier)` in a fresh Node outside any install. */
function resolveOutside(specifier: string): { out: string; err: string } {
  const dir = mkdtempSync(join(tmpdir(), "testbud-self-"));
  try {
    const probe = join(dir, "probe.mjs");
    writeFileSync(
      probe,
      `import { register } from "node:module";\n` +
        `register(${JSON.stringify(HOOK.href)});\n` +
        `console.log(import.meta.resolve(${JSON.stringify(specifier)}));\n`,
    );
    const run = spawnSync(process.execPath, [probe], {
      cwd: dir,
      env: { ...process.env, TESTBUD_SELF_ROOT: ROOT },
      encoding: "utf8",
    });
    return { out: run.stdout.trim(), err: run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the testbud self-resolve rescue", () => {
  it("an import of a subpath reaches its ES module", () => {
    const run = resolveOutside("testbud/eval");
    expect(run.err).toBe("");
    // Guards: the `require` door here made tsx compile dist as CommonJS.
    expect(run.out).toBe(
      pathToFileURL(join(ROOT, "dist", "entries", "eval.js")).href,
    );
  });

  it("a subpath the package does not export keeps Node's own error", () => {
    const run = resolveOutside("testbud/nope");
    // Guards: the rescue returns null, so the original not-found error stands.
    expect(run.err).toContain("ERR_MODULE_NOT_FOUND");
    expect(run.out).toBe("");
  });
});
