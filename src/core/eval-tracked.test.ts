/**
 * The pure part of the eval lock's tracked inputs: path-independent keys, the
 * walk over recorded resolve edges, the cut of `assert`/`skipIf`, which reads
 * and env names count as the eval's own, and what `--check` calls drift.
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { join, sep } from "node:path";

import {
  closureOf,
  driftOf,
  envText,
  ownReads,
  packageAt,
  packageKey,
  parsePackageKey,
  projectKey,
  unlockedEnv,
  withoutHooks,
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

describe("withoutHooks", () => {
  const file = (assertBody: string, fired = "true"): string =>
    `import { defineEval } from "testbud";\n` +
    `export default defineEval({\n` +
    `  measureTriggerRate: { fired: () => ${fired} },\n` +
    `  assert: (r) => { ${assertBody} },\n` +
    `  "skipIf": () => false,\n` +
    `});\n`;

  it("an assert or skipIf edit leaves the hashed text alone", () => {
    // Guards: a threshold edit replays (assert re-runs on the replayed report).
    assert.equal(
      withoutHooks("x.eval.mjs", file("if (r.n < 1) throw 0;")),
      withoutHooks("x.eval.mjs", file("if (r.n < 9) throw 0;")),
    );
  });

  it("any other edit moves it", () => {
    assert.notEqual(
      withoutHooks("x.eval.mjs", file("x")),
      withoutHooks("x.eval.mjs", file("x", "false")),
    );
  });

  it("finds `defineEval` called on a namespace too, and leaves other calls alone", () => {
    const ns = `export default t.defineEval({ assert: () => 1, a: 2 });\nother({ assert: 3 });\n`;
    assert.equal(
      withoutHooks("x.eval.mjs", ns),
      `export default t.defineEval({ , a: 2 });\nother({ assert: 3 });\n`,
    );
    assert.equal(
      withoutHooks("x.eval.mjs", "defineEval(spec);"),
      "defineEval(spec);",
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

  it("keeps only project files the eval's own code read, never module sources", () => {
    const kept = ownReads(reads, {
      root,
      moduleFiles: new Set([p("r", "lib", "a.mjs")]),
      ownCode: new Set([own]),
    });
    // Guards: testbud's reads, packages, its own dir and the loader stay out.
    assert.deepEqual(kept, [p("r", "data.json")]);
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
});

describe("driftOf", () => {
  const recorded: TrackedInputs = {
    code: { "x.eval.mjs": "1", "lib/a.mjs": "2" },
    reads: { "data.json": "3" },
    env: { A: "4", B: "5" },
    envUnlocked: [],
  };
  const now = (over: Partial<CurrentInputs> = {}): CurrentInputs => ({
    code: (k) => ({ kind: "hash", hash: recorded.code[k] ?? "" }),
    read: (k) => ({ kind: "hash", hash: recorded.reads[k] ?? "" }),
    env: (n) => recorded.env[n] ?? "",
    declaredEnv: ["A", "B"],
    ...over,
  });

  it("is empty when nothing moved", () => {
    assert.deepEqual(driftOf(recorded, now()), []);
  });

  it("names each moved, missing or re-declared input", () => {
    const lines = driftOf(
      recorded,
      now({
        code: (k) =>
          k === "lib/a.mjs" ? { kind: "missing" } : { kind: "hash", hash: "1" },
        read: () => ({ kind: "hash", hash: "x" }),
        env: (n) => (n === "A" ? "changed" : "5"),
        declaredEnv: ["A", "C"],
      }),
    );
    // Guards: every kind of move is stale, never a replay.
    assert.equal(lines.length, 5);
    for (const key of ["lib/a.mjs", "data.json", "env A", "env B", "env C"])
      assert.ok(
        lines.some((l) => l.includes(key)),
        key,
      );
  });
});

it("an unset env variable and an empty one hash apart", () => {
  assert.notEqual(envText(undefined), envText(""));
});
