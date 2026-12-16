/**
 * Tests for the eval kit's kernel (src/core/eval-kit.ts): a piece's options
 * are parsed when it is built, and its key is a frozen copy of plain data.
 */
import { test } from "vitest";
import assert from "node:assert/strict";
import { Schema } from "effect";

import {
  aggregator,
  cannotTell,
  frozenCopy,
  isCannotTell,
  scorer,
} from "./eval-kit.js";
import { field, untyped } from "./eval-kit.test-support.js";
import type { KeySchema } from "./eval-kit-types.js";

const TopK = Schema.toStandardSchemaV1(
  Schema.Struct({ k: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)) }),
);

test("a keyed piece is parsed when built: a bad key, an unknown option and a key with no schema are refused", () => {
  // Guards: a third-party piece's options get the same parse as a built-in's (J-third-party-key).
  assert.throws(
    () => aggregator({ id: "acme:topK", key: { k: 0 }, schema: TopK }, () => 0),
    /acme:topK/,
  );
  // Guards: a schema that strips an unknown key is caught (P2-excess-third-party).
  assert.throws(
    () =>
      aggregator(
        { id: "acme:topK", key: { k: 3, typo: 1 }, schema: TopK },
        () => 0,
      ),
    /\["typo"\] is not an option/,
  );
  assert.throws(
    () => scorer(untyped({ id: "x", key: { k: 1 } }), () => 1),
    /meta.key is set and meta.schema is not/,
  );
  assert.throws(
    () => scorer(untyped({ id: "x", schema: TopK }), () => 1),
    /meta.schema is set and meta.key is not/,
  );
});

test("a validator that renames keys is refused, and the message says so", () => {
  const rename: KeySchema = {
    "~standard": {
      version: 1,
      vendor: "t",
      validate: (u) => ({ value: { topK: field(u, "top_k") } }),
    },
  };
  assert.throws(
    () =>
      aggregator({ id: "acme:r", key: { top_k: 3 }, schema: rename }, () => 0),
    /renames keys/,
  );
});

test("an async validator is refused when the piece is built", () => {
  const slow: KeySchema = {
    "~standard": {
      version: 1,
      vendor: "t",
      validate: (u) => Promise.resolve({ value: u }),
    },
  };
  assert.throws(
    () => aggregator({ id: "a", key: { k: 1 }, schema: slow }, () => 0),
    /asynchronously/,
  );
});

test("the parsed key is a frozen deep copy, a pre-frozen caller object's children included", () => {
  const child = { n: 1 };
  const given = Object.freeze({ k: 3, child });
  const pass: KeySchema = {
    "~standard": { version: 1, vendor: "t", validate: (u) => ({ value: u }) },
  };
  const p = aggregator({ id: "a", key: given, schema: pass }, () => 0);
  child.n = 2;
  // Guards: V-prefrozen-piece, editing the caller's child after the build leaves meta.key alone.
  assert.deepEqual(p.meta?.key, { k: 3, child: { n: 1 } });
  assert.ok(Object.isFrozen(field(p.meta?.key, "child")));
});

test("two pieces from one function keep their own meta; the function is not written to", () => {
  const fn = () => 1;
  const a = scorer({ id: "a" }, fn);
  const b = scorer({ id: "b" }, fn);
  assert.equal(a.meta?.id, "a");
  assert.equal(b.meta?.id, "b");
  assert.ok(!Object.hasOwn(fn, "meta"));
});

test("frozenCopy copies plain data, keeps a RegExp, and refuses what is not data", () => {
  const re = /x/;
  const out = frozenCopy({ a: [1, { b: 2 }], re });
  assert.deepEqual(out, { a: [1, { b: 2 }], re });
  const list = field(out, "a");
  assert.ok(Array.isArray(list) && Object.isFrozen(list[1]));
  assert.equal(field(out, "re"), re);
  // Guards: a function or a class instance in a lock key is refused, not kept by reference.
  assert.throws(
    () => frozenCopy({ f: () => 1 }),
    /key\.f is a function, not lock-key data/,
  );
  assert.throws(() => frozenCopy([new Date(0)]), /key\[0\] is an object/);
});

test("cannotTell is a frozen tag, and only the tag reads as cannot-tell", () => {
  const t = cannotTell("why");
  assert.ok(Object.isFrozen(t));
  assert.ok(isCannotTell(t));
  assert.ok(!isCannotTell({ "~cannotTell": "yes" }));
  assert.ok(!isCannotTell(null));
});
