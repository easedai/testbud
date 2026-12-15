/**
 * Where the files a lock names are on this machine: the root its keys start
 * from (the git top level, else the nearest package), the key of a resolved
 * URL (a project path, or a package by name and version), and a resolver
 * that refuses to exist where Node would silently ignore the importer.
 */
import { it } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  keyOfUrl,
  projectRoot,
  specifierAt,
  specifierKey,
  versionOf,
} from "./eval-code-files.io.js";

const temp = (): string =>
  realpathSync(mkdtempSync(join(tmpdir(), "testbud-codefiles-")));

function pkg(dir: string, version: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
  writeFileSync(join(dir, "i.js"), "1\n");
}

it("the root is the git top level, so a sibling package's file has a key", () => {
  const ws = temp();
  try {
    const app = join(ws, "packages", "app");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, "package.json"), "{}");
    assert.equal(projectRoot(join(app)), app, "outside git: nearest package");
    spawnSync("git", ["init", "-q"], { cwd: ws });
    // Guards: a read in `shared/` beside the eval's package is inside the root.
    assert.equal(projectRoot(app), ws);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

it("a resolved URL keys as a project path or a package by name and version", () => {
  const ws = temp();
  try {
    pkg(join(ws, "node_modules", "dep"), "1.2.3");
    pkg(join(ws, "node_modules", "dep", "node_modules", "inner"), "0.1.0");
    const key = (path: string): string =>
      keyOfUrl(pathToFileURL(join(ws, path)).href, ws);
    assert.equal(key("lib/a.mjs"), "lib/a.mjs");
    assert.equal(key("node_modules/dep/i.js"), "pkg:dep@1.2.3/i.js");
    assert.equal(
      key("node_modules/dep/node_modules/inner/i.js"),
      "pkg:inner@0.1.0/i.js",
    );
    assert.equal(keyOfUrl("node:fs", ws), "node:fs");
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

it("a package.json without a version, or none at all, reads as unknown", () => {
  const dir = temp();
  try {
    writeFileSync(join(dir, "package.json"), "{}");
    assert.equal(versionOf(dir), "unknown");
    assert.equal(versionOf(join(dir, "absent")), "unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Run `nodeResolver` from the built module in a fresh Node, with or without the flag. */
function resolveInChild(ws: string, flags: readonly string[]): string {
  const mod = pathToFileURL(
    join(process.cwd(), "dist", "host", "eval-code-files.io.js"),
  ).href;
  const from = pathToFileURL(join(ws, "x.mjs")).href;
  const script = `const { nodeResolver } = await import(${JSON.stringify(mod)});
const r = nodeResolver(${JSON.stringify(ws)});
const at = (s, k) => { const u = r.resolve(s, ${JSON.stringify(from)}, k); return u && r.keyOf(u); };
console.log(r === undefined ? "none" : [at("dep", "import"), at("dep", "require"), at("absent", "import") ?? "none"].join(" "));`;
  const run = spawnSync(
    process.execPath,
    [...flags, "--input-type=module", "-e", script],
    { encoding: "utf8" },
  );
  return run.stdout.trim();
}

it("a resolver exists only where Node resolves from the importer", () => {
  const ws = temp();
  try {
    pkg(join(ws, "node_modules", "dep"), "1.0.0");
    writeFileSync(
      join(ws, "node_modules", "dep", "package.json"),
      JSON.stringify({ version: "1.0.0", main: "i.js" }),
    );
    // Guards: without the flag Node resolves from the caller, a wrong answer, so there is no resolver.
    assert.equal(resolveInChild(ws, []), "none");
    assert.equal(
      resolveInChild(ws, ["--experimental-import-meta-resolve"]),
      "pkg:dep@1.0.0/i.js pkg:dep@1.0.0/i.js none",
    );
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

it("keeps an absolute path or file: URL from the project root, and makes it again at another root", () => {
  const url = specifierKey("file:///home/me/p/lib/dyn.mjs", "/home/me/p");
  const path = specifierKey("/home/me/p/lib/x.cjs", "/home/me/p");
  // Guards: no machine path lands in a committed lock.
  assert.ok(!url.includes("/home/me") && !path.includes("/home/me"));
  assert.equal(specifierAt(url, "import", "/ci/w"), "file:///ci/w/lib/dyn.mjs");
  assert.equal(specifierAt(path, "require", "/ci/w"), "/ci/w/lib/x.cjs");
  assert.equal(specifierKey("./b", "/home/me/p"), "./b");
  assert.equal(specifierAt("dep", "import", "/ci/w"), "dep");
});
