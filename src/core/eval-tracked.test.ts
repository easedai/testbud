/**
 * The pure part of the eval lock's tracked inputs: path-independent keys, the
 * walk over recorded resolve edges, which reads and env names count as the
 * eval's own, and what `--check` calls drift.
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { join, sep } from "node:path";

import {
  closureOf,
  driftOf,
  enumeratesEnv,
  envText,
  isInside,
  ownReads,
  packageAt,
  packageKey,
  parsePackageKey,
  projectKey,
  unlockedEnv,
  type CurrentInputs,
  type TrackedInputs,
} from "./eval-tracked.js";

const p = (...parts: string[]): string => join(sep, ...parts);

describe("keys", () => {
  it("a package file keys by name, version and inner path, wherever the store is", () => {
    const npm = packageAt(p("proj", "node_modules", "dep", "lib", "i.js"));
    const pnpm = packageAt(
      p(
        "proj",
        "node_modules",
        ".pnpm",
        "dep@1.0.0",
        "node_modules",
        "dep",
        "lib",
        "i.js",
      ),
    );
    // Guards: the same package installed by two package managers is one key.
    assert.ok(npm !== undefined && pnpm !== undefined);
    assert.equal(packageKey(npm, "1.0.0"), packageKey(pnpm, "1.0.0"));
    assert.equal(npm.dir, p("proj", "node_modules", "dep"));
  });

  it("a scoped package keeps its scope, and its key parses back", () => {
    const pkg = packageAt(p("w", "node_modules", "@s", "n", "x.js"));
    assert.ok(pkg !== undefined);
    const key = packageKey(pkg, "2.0.0");
    assert.deepEqual(parsePackageKey(key), {
      name: "@s/n",
      version: "2.0.0",
      inner: "x.js",
    });
  });

  it("a path with no package under node_modules is not a package", () => {
    assert.equal(packageAt(p("proj", "lib", "a.js")), undefined);
    assert.equal(packageAt(p("proj", "node_modules")), undefined);
    assert.equal(packageAt(p("proj", "node_modules", "@s", "n")), undefined);
  });

  it("a project key is the /-separated path from the root, `..` outside it", () => {
    assert.equal(projectKey(p("r", "lib", "a.mjs"), p("r")), "lib/a.mjs");
    assert.equal(projectKey(p("x", "a.mjs"), p("r")), "../x/a.mjs");
  });

  it("a project key is not a package key", () => {
    assert.equal(parsePackageKey("lib/a.mjs"), undefined);
    assert.equal(parsePackageKey("pkg:broken"), undefined);
  });
});

describe("closureOf", () => {
  const edges: [string, string][] = [
    ["", "file:///engine/run.js"],
    ["file:///engine/run.js", "file:///p/x.eval.mjs"],
    ["file:///engine/run.js", "file:///p/node_modules/shared/i.js"],
    ["file:///p/x.eval.mjs", "file:///engine/index.js"],
    ["file:///p/x.eval.mjs", "node:fs"],
    ["file:///p/x.eval.mjs", "file:///p/lib/a.mjs"],
    ["file:///p/lib/a.mjs", "file:///p/node_modules/shared/i.js"],
    ["file:///engine/index.js", "file:///p/node_modules/only-engine/i.js"],
    ["file:///p/lib/a.mjs", "data:text/javascript,1"],
  ];
  const closure = closureOf(edges, "file:///p/x.eval.mjs", (u) =>
    u.startsWith("file:///engine/"),
  );

  it("holds what the eval reaches, a package the engine loaded first included", () => {
    // Guards: a dependency testbud loaded before the eval still counts.
    assert.deepEqual(closure, [
      "file:///p/lib/a.mjs",
      "file:///p/node_modules/shared/i.js",
      "file:///p/x.eval.mjs",
    ]);
  });

  it("does not enter the cut, built-ins or data: URLs", () => {
    assert.equal(
      closure.some((u) => u.includes("only-engine")),
      false,
    );
    assert.equal(
      closure.some((u) => !u.startsWith("file:")),
      false,
    );
  });
});

describe("ownReads and unlockedEnv", () => {
  const root = p("r");
  const own = "file:///r/x.eval.mjs";
  const reads = new Map<string, Set<string>>([
    [p("r", "data.json"), new Set([own])],
    [p("r", "engine.json"), new Set(["file:///engine/a.js"])],
    [p("elsewhere", "a.json"), new Set([own])],
    [p("r", "node_modules", "d", "package.json"), new Set([own])],
    [p("r", ".testbud", "x.json"), new Set([own])],
    [p("r", "lib", "a.mjs"), new Set([own])],
    [root, new Set([own])],
  ]);

  it("keeps the files the eval's own code read, never packages or module sources", () => {
    const kept = ownReads(reads, {
      root,
      moduleFiles: new Set([p("r", "lib", "a.mjs")]),
      ownCode: new Set([own]),
    });
    // Guards: packages, testbud's own dir and the loader's module reads stay out;
    // a read outside the root is kept, so the caller names it rather than drop it.
    assert.deepEqual(kept, [p("elsewhere", "a.json"), p("r", "data.json")]);
  });

  it("names an env variable only when the project's code read it undeclared", () => {
    const env = new Map<string, Set<string>>([
      ["THRESHOLD", new Set([own])],
      ["OTHER", new Set([own])],
      ["DEBUG", new Set(["file:///r/node_modules/d/i.js"])],
    ]);
    assert.deepEqual(unlockedEnv(env, new Set([own]), ["THRESHOLD"]), [
      "OTHER",
    ]);
  });

  it("counts an enumeration of process.env only when the project's code made it", () => {
    assert.equal(enumeratesEnv(new Set([own]), new Set([own])), true);
    assert.equal(
      enumeratesEnv(new Set(["file:///r/node_modules/d/i.js"]), new Set([own])),
      false,
    );
  });

  it("a path is inside the root by its segments, never by a shared prefix", () => {
    assert.equal(isInside(p("r", "a", "b.json"), root), true);
    assert.equal(isInside(p("rx", "b.json"), root), false);
    assert.equal(isInside(p("r", "..x", "b.json"), root), true);
    assert.equal(isInside(p("elsewhere", "a.json"), root), false);
  });
});

describe("driftOf", () => {
  const recorded: TrackedInputs = {
    code: { "x.eval.mjs": "1", "lib/a.mjs": "2" },
    reads: { "data.json": "3" },
    env: { A: "4", B: "5" },
    envUnlocked: [],
    imports: [],
    unresolved: [],
    absent: ["override.json"],
    envEnumerated: false,
  };
  const now = (over: Partial<CurrentInputs> = {}): CurrentInputs => ({
    resolutions: [],
    code: (k) => ({ kind: "hash", hash: recorded.code[k] ?? "" }),
    read: (k) =>
      k in recorded.reads
        ? { kind: "hash", hash: recorded.reads[k] ?? "" }
        : { kind: "missing" },
    env: (n) => recorded.env[n] ?? "",
    declaredEnv: ["A", "B"],
    ...over,
  });

  it("is empty when nothing moved, and names each moved, missing or appeared input", () => {
    assert.deepEqual(driftOf(recorded, now()), []);
    const lines = driftOf(
      recorded,
      now({
        resolutions: ['import "dep" from x.eval.mjs: now pkg:dep@2/i.js'],
        code: (k) =>
          k === "lib/a.mjs" ? { kind: "missing" } : { kind: "hash", hash: "1" },
        read: () => ({ kind: "hash", hash: "x" }),
        env: (n) => (n === "A" ? "changed" : "5"),
        declaredEnv: ["A", "C"],
      }),
    );
    // Guards: every kind of move is stale, never a replay.
    assert.equal(lines.length, 7);
    const envs = ["A", "B", "C"].map((n) => `env ${n}`);
    for (const key of [
      "dep",
      "lib/a.mjs",
      "data.json",
      "override.json",
      ...envs,
    ])
      assert.ok(
        lines.some((l) => l.includes(key)),
        key,
      );
  });
});

it("an unset env variable and an empty one hash apart", () => {
  assert.notEqual(envText(undefined), envText(""));
});
