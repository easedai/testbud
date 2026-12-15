/**
 * Finding the files a lock names on this machine: a project key resolves from
 * the root, a package key is found above the project with its recorded
 * version, a package reached only through another one is found, and a version
 * that no longer matches is not found.
 */
import { it } from "vitest";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { codeFiles, projectRoot, versionOf } from "./eval-code-files.io.js";

function pkg(dir: string, version: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
  writeFileSync(join(dir, "i.js"), "1\n");
}

it("finds project files and packages hoisted above the project, by version", () => {
  const ws = realpathSync(mkdtempSync(join(tmpdir(), "testbud-codefiles-")));
  try {
    const app = join(ws, "packages", "app");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, "package.json"), "{}");
    pkg(join(ws, "node_modules", "dep"), "1.2.3");
    // `inner` is reachable only from `dep`'s own node_modules.
    pkg(join(ws, "node_modules", "dep", "node_modules", "inner"), "0.1.0");
    assert.equal(projectRoot(join(app, "src")), app);
    const files = codeFiles(
      [
        "x.eval.mjs",
        "pkg:dep@1.2.3/i.js",
        "pkg:inner@0.1.0/i.js",
        "pkg:dep@9.9.9/i.js",
      ],
      app,
    );
    assert.equal(files.get("x.eval.mjs"), join(app, "x.eval.mjs"));
    assert.equal(
      files.get("pkg:dep@1.2.3/i.js"),
      join(ws, "node_modules", "dep", "i.js"),
    );
    assert.equal(
      files.get("pkg:inner@0.1.0/i.js"),
      join(ws, "node_modules", "dep", "node_modules", "inner", "i.js"),
    );
    // Guards: a version that is not installed is a different package, never the one on disk.
    assert.equal(files.get("pkg:dep@9.9.9/i.js"), undefined);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

it("a package.json without a version, or none at all, reads as unknown", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "testbud-codefiles-")));
  try {
    writeFileSync(join(dir, "package.json"), "{}");
    assert.equal(versionOf(dir), "unknown");
    assert.equal(versionOf(join(dir, "absent")), "unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
