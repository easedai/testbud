/**
 * A piece's options are parsed once, when it is built: a bad key, a key its
 * schema drops, an async schema and a key without its schema all throw at the
 * builder, and the piece keeps a frozen copy the caller cannot change.
 */
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";
import { callUntyped } from "./fake-run.test-support.js";
import { frozenCopy, parsedMeta, withMeta, type KeySchema } from "./piece.js";

const opts = Schema.toStandardSchemaV1(
  Schema.Struct({ min: Schema.Number, tags: Schema.Array(Schema.String) }),
);

const asyncSchema: KeySchema = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => Promise.resolve({ value }),
  },
};

describe("parsedMeta", () => {
  it("parses the key with its schema when the piece is built", () => {
    // Guards: the key the engine keeps is the schema's output.
    expect(
      parsedMeta({ id: "t:p", key: { min: 1, tags: ["a"] }, schema: opts }).key,
    ).toEqual({ min: 1, tags: ["a"] });
  });

  it("throws on a key its schema rejects, naming the piece and the path", () => {
    // Guards: a bad option fails at the builder, before any run spends.
    expect(() =>
      parsedMeta({ id: "t:p", key: { min: "1", tags: [] }, schema: opts }),
    ).toThrow(/t:p.*min/);
  });

  it("throws on an option the schema does not know (it would be stripped)", () => {
    // Guards: a typo in an option is an error, never a silent default.
    expect(() =>
      parsedMeta({
        id: "t:p",
        key: { min: 1, tags: [], mni: 2 },
        schema: opts,
      }),
    ).toThrow(/mni/);
  });

  it("refuses an async schema", () => {
    // Guards: a piece's options are parsed at build time, synchronously.
    expect(() =>
      parsedMeta({ id: "t:p", key: { a: 1 }, schema: asyncSchema }),
    ).toThrow(TypeError);
  });

  it("refuses a key with no schema and a schema with no key", () => {
    // Guards: options nothing parses never reach the engine.
    expect(() => callUntyped(parsedMeta, { id: "t:p", key: { a: 1 } })).toThrow(
      TypeError,
    );
    expect(() => callUntyped(parsedMeta, { id: "t:p", schema: opts })).toThrow(
      TypeError,
    );
  });

  it("refuses a schema that is not a Standard Schema validator", () => {
    // Guards: the one parse path is Standard Schema v1, for built-ins and third parties alike.
    expect(() =>
      callUntyped(parsedMeta, {
        id: "t:p",
        key: { a: 1 },
        schema: { parse: () => 1 },
      }),
    ).toThrow(TypeError);
  });
});

describe("options are frozen", () => {
  it("keeps a frozen deep copy: the caller's later edit does not reach the piece", () => {
    const key = { min: 1, tags: ["a"] };
    const f = withMeta({ id: "t:p", key, schema: opts }, () => 0);
    key.tags.push("b");
    // Guards: a piece's options cannot change after it was built.
    expect(f.meta.key).toEqual({ min: 1, tags: ["a"] });
    expect(Object.isFrozen(Reflect.get(Object(f.meta.key), "tags"))).toBe(true);
  });

  it("copies an already-frozen object too (freeze is shallow)", () => {
    const inner = { n: 1 };
    const out = frozenCopy(Object.freeze({ inner }));
    // Guards: a frozen outer object still gets its inner objects copied and frozen.
    expect(Reflect.get(Object(out), "inner")).not.toBe(inner);
    expect(Object.isFrozen(Reflect.get(Object(out), "inner"))).toBe(true);
  });

  it("builds a new function, so two pieces from one function keep their own meta", () => {
    const fn = (): number => 1;
    const a = withMeta({ id: "t:a" }, fn);
    const b = withMeta({ id: "t:b" }, fn);
    // Guards: the caller's function is never written to.
    expect([a.meta.id, b.meta.id, Reflect.get(fn, "meta")]).toEqual([
      "t:a",
      "t:b",
      undefined,
    ]);
  });
});
