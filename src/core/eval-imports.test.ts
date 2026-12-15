/**
 * The recorded resolutions and their check, over a resolver made of a table:
 * the lock keeps one resolution per importer, kind and specifier, and the
 * check follows only resolutions that still land where they did.
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";

import { importsOf, resolvedNow, type Resolver } from "./eval-imports.js";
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
      imports,
      entry,
      resolver({ "u:a ./b": "u:b", "u:b dep": "u:pkg:dep@1" }),
    );
    assert.deepEqual(now.moved, []);
    // Guards: an importer the walk never reaches (`c`) is not resolved at all.
    assert.deepEqual([...now.urls.keys()], ["a", "b", "pkg:dep@1"]);
  });

  it("names a resolution that lands elsewhere or nowhere, and stops there", () => {
    const moved = resolvedNow(
      imports,
      entry,
      resolver({ "u:a ./b": "u:b", "u:b dep": "u:pkg:dep@2" }),
    );
    assert.deepEqual(moved.moved, [
      'import "dep" from b: now pkg:dep@2, was pkg:dep@1',
    ]);
    assert.equal(moved.urls.has("pkg:dep@2"), false);
    const gone = resolvedNow(imports, entry, resolver({}));
    assert.deepEqual(gone.moved, ['import "./b" from a: no longer resolves']);
    assert.deepEqual([...gone.urls.keys()], ["a"]);
  });
});
