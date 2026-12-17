/**
 * The recorded resolutions and their check, over a resolver made of a table:
 * the lock keeps one resolution per importer, kind and specifier, and the
 * check follows only resolutions that still land where they did.
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";

import {
  importsOf,
  resolvedNow,
  unresolvedOf,
  type Resolver,
} from "./eval-imports.js";
import type { TrackedImport } from "./eval-tracked.js";

describe("importsOf", () => {
  it("keeps the resolutions inside the closure, once each, sorted", () => {
    const imports = importsOf(
      [
        ["u:b", "./c", "u:c", "import"],
        ["u:a", "./b", "u:b", "import"],
        ["u:a", "./b", "u:b", "import"],
        ["u:a", "fs", "node:fs", "import"],
        ["", "u:a", "u:a", "import"],
      ],
      new Set(["u:a", "u:b", "u:c"]),
      (u) => u.slice(2),
    );
    assert.deepEqual(
      imports.map((i) => `${i.from} ${i.specifier} ${i.to}`),
      ["a ./b b", "b ./c c"],
    );
  });
});

describe("resolvedNow", () => {
  const imp = (from: string, specifier: string, to: string): TrackedImport => ({
    from,
    specifier,
    kind: "import",
    to,
  });
  const imports = [
    imp("a", "./b", "b"),
    imp("b", "dep", "pkg:dep@1"),
    imp("c", "x", "y"),
  ];
  /** `table` maps importer URL + specifier to the URL it resolves to now. */
  const resolver = (table: Record<string, string>): Resolver => ({
    resolve: (spec, parent) => table[`${parent} ${spec}`],
    keyOf: (u) => u.replace(/^u:/, ""),
  });
  const entry = { key: "a", url: "u:a" };

  it("follows each resolution that lands where it did", () => {
    const now = resolvedNow(
      { imports, unresolved: [] },
      entry,
      resolver({ "u:a ./b": "u:b", "u:b dep": "u:pkg:dep@1" }),
    );
    assert.deepEqual(now.moved, []);
    // Guards: an importer the walk never reaches (`c`) is not resolved at all.
    assert.deepEqual([...now.urls.keys()], ["a", "b", "pkg:dep@1"]);
  });

  it("names a resolution that lands elsewhere or nowhere, and stops there", () => {
    const moved = resolvedNow(
      { imports, unresolved: [] },
      entry,
      resolver({ "u:a ./b": "u:b", "u:b dep": "u:pkg:dep@2" }),
    );
    assert.deepEqual(moved.moved, [
      'import "dep" from b: now pkg:dep@2, was pkg:dep@1',
    ]);
    assert.equal(moved.urls.has("pkg:dep@2"), false);
    const gone = resolvedNow({ imports, unresolved: [] }, entry, resolver({}));
    assert.deepEqual(gone.moved, ['import "./b" from a: no longer resolves']);
    assert.deepEqual([...gone.urls.keys()], ["a"]);
  });
});

describe("unresolvedOf", () => {
  it("keeps a failed resolution from the closure, unless the same one resolved later", () => {
    const failed = unresolvedOf(
      {
        failures: [
          ["u:a", "./opt", "import"],
          ["u:a", "./retry", "import"],
          ["u:x", "./outside", "import"],
        ],
        edges: [["u:a", "./retry", "u:r", "import"]],
      },
      new Set(["u:a"]),
      (u) => u.slice(2),
    );
    assert.deepEqual(failed, [
      { from: "a", specifier: "./opt", kind: "import" },
    ]);
  });
});

describe("resolvedNow with imports that failed when recorded", () => {
  const entry = { key: "a", url: "u:a" };
  const r = (table: Record<string, string>): Resolver => ({
    resolve: (spec, parent) => table[`${parent} ${spec}`],
    keyOf: (u) => u.replace(/^u:/, ""),
  });
  const unresolved = [
    { from: "a", specifier: "./opt", kind: "import" as const },
  ];

  it("is stale when one resolves now", () => {
    const now = resolvedNow(
      { imports: [], unresolved },
      entry,
      r({ "u:a ./opt": "u:opt" }),
    );
    // Guards: the P0 — an optional import that appears must not replay.
    assert.deepEqual(now.moved, [
      'import "./opt" from a: resolves now, to opt; it did not when recorded',
    ]);
  });

  it("is quiet while it still fails", () => {
    assert.deepEqual(
      resolvedNow({ imports: [], unresolved }, entry, r({})).moved,
      [],
    );
  });
});
