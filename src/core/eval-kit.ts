/**
 * The eval kit's KERNEL for pieces: "cannot tell", and `scorer()` /
 * `aggregator()`, which attach data to a function. The engine's samples live
 * in `eval-samples.ts`, the one statistic type in `eval-stat.ts`.
 *
 * A piece's options are PARSED when it is built: a keyed piece names the
 * schema that parses its key, an option the schema does not know is refused
 * (a schema that strips it is caught by comparing keys), and the piece keeps a
 * frozen deep copy of plain data, so editing the caller's object afterwards
 * changes nothing. A built-in gets no check a third-party piece cannot have:
 * both pass the same `meta.schema`.
 *
 * Pure.
 */
import { mapValues } from "remeda";
import type {
  Aggregator,
  CannotTell,
  KeyData,
  KeySchema,
  PieceMeta,
  ReduceInput,
  Samples,
  Scored,
  ScoreContext,
  Scorer,
} from "./eval-kit-types.js";

// ---------------------------------------------------------------- cannot tell

/** A frozen "cannot tell" tag; authors reach it only through a context. */
export const cannotTell = (why: string): CannotTell =>
  Object.freeze({ "~cannotTell": true as const, why });

/** Whether a value is the "cannot tell" tag. */
export const isCannotTell = (x: unknown): x is CannotTell =>
  typeof x === "object" &&
  x !== null &&
  "~cannotTell" in x &&
  x["~cannotTell"] === true &&
  "why" in x &&
  typeof x.why === "string";

/** A value as a message shows it. */
export function shown(v: unknown): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (v === null) return "null";
  if (typeof v === "object") return "an object";
  return typeof v === "number" || typeof v === "boolean" || v === undefined
    ? String(v)
    : `a ${typeof v}`;
}

/** The brand on the engine's bill (`UsageSummary`): a hand-built object lacks it. */
export const BILL: unique symbol = Symbol("testbud.bill");

// ---------------------------------------------------------------- the key

/** Whether `x` is a non-null object (an array included). */
export const isObject = (x: unknown): x is object =>
  typeof x === "object" && x !== null;

const isPlain = (x: unknown): x is Readonly<Record<string, unknown>> =>
  isObject(x) &&
  (Object.getPrototypeOf(x) === Object.prototype ||
    Object.getPrototypeOf(x) === null);

const isLeaf = (
  x: unknown,
): x is string | number | boolean | null | Readonly<RegExp> =>
  x === null ||
  x instanceof RegExp ||
  ["string", "number", "boolean"].includes(typeof x);

/**
 * A frozen deep COPY of lock-key data, made every time (an already-frozen
 * object too: `Object.freeze` is shallow). A value that is not data (a
 * function, a class instance) has no place in a lock key and is refused.
 */
export function frozenCopy(x: unknown, path = "key"): KeyData {
  if (Array.isArray(x)) return copyList(x, path);
  if (isPlain(x)) return copyRecord(x, path);
  return leafOf(x, path);
}

const copyList = (xs: readonly unknown[], path: string): KeyData =>
  Object.freeze(xs.map((v, i) => frozenCopy(v, `${path}[${String(i)}]`)));

const copyRecord = (
  x: Readonly<Record<string, unknown>>,
  path: string,
): KeyData =>
  Object.freeze(mapValues(x, (v, k) => frozenCopy(v, `${path}.${k}`)));

function leafOf(x: unknown, path: string): KeyData {
  if (x === undefined || isLeaf(x)) return x;
  throw new TypeError(
    `${path} is ${shown(x)}, not lock-key data (a string, number, boolean, null, RegExp, list or plain object)`,
  );
}

const childOf = (output: object, k: string): unknown =>
  new Map<string, unknown>(Object.entries(output)).get(k);

/** The first key of `input` that `output` lacks, at any depth. */
function droppedKey(
  input: unknown,
  output: unknown,
  path: string,
): string | undefined {
  if (!isObject(input) || !isObject(output)) return undefined;
  return Object.entries(input).reduce<string | undefined>((found, [k, v]) => {
    const at = path + `[${JSON.stringify(k)}]`;
    if (found !== undefined) return found;
    return Object.hasOwn(output, k)
      ? droppedKey(v, childOf(output, k), at)
      : at;
  }, undefined);
}

const isThenable = (x: unknown): x is PromiseLike<unknown> =>
  (isObject(x) || typeof x === "function") &&
  "then" in x &&
  typeof x.then === "function";

type Issue = {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[];
};
const segment = (k: PropertyKey | { readonly key: PropertyKey }): string =>
  JSON.stringify(String(typeof k === "object" ? k.key : k));
const issueLine = (x: Issue): string =>
  x.path && x.path.length > 0
    ? `${x.message} at [${x.path.map(segment).join("][")}]`
    : x.message;

/** Parse one piece's key with its own schema: refuse an issue, an async answer, a dropped key. */
function parseKey(id: string, schema: KeySchema, key: unknown): KeyData {
  const r = schema["~standard"].validate(key);
  if (isThenable(r))
    throw new TypeError(
      `${id}: meta.schema validated asynchronously; a piece is parsed when it is built, so its schema must answer at once`,
    );
  if (r.issues !== undefined && r.issues.length > 0)
    throw new TypeError(`${id}: ${r.issues.map(issueLine).join("; ")}`);
  const value = "value" in r ? r.value : undefined;
  const dropped = droppedKey(key, value, "options");
  if (dropped !== undefined)
    throw new TypeError(
      `${id}: ${dropped} is not an option of this piece (its schema does not know it): a typo, or a validator that renames keys, which a piece's schema must not do`,
    );
  return frozenCopy(value);
}

// ---------------------------------------------------------------- the meta

const isSchema = (x: unknown): x is KeySchema =>
  (isObject(x) || typeof x === "function") &&
  "~standard" in x &&
  isObject(x["~standard"]) &&
  "validate" in x["~standard"] &&
  typeof x["~standard"].validate === "function";

/** A JavaScript caller's meta: nothing is known about its key or schema. */
type LooseMeta = { readonly key?: unknown; readonly schema?: unknown };

/** Refuse a key without a schema, or a schema without a key. */
function checkPair(id: string, hasKey: boolean, hasSchema: boolean): void {
  if (hasKey && !hasSchema)
    throw new TypeError(
      `${id}: meta.key is set and meta.schema is not: nothing would parse these options. Give the piece a schema (a Standard Schema v1 validator; a key that only folds the keys of pieces already built names one that accepts anything)`,
    );
  if (!hasKey && hasSchema)
    throw new TypeError(
      `${id}: meta.schema is set and meta.key is not: there is nothing to parse (a typo for key?)`,
    );
}

/** The parsed key with its schema, or undefined for a piece with no options. */
function keyOf(
  id: string,
  m: LooseMeta,
): { readonly key: KeyData; readonly schema: KeySchema } | undefined {
  const hasKey = m.key !== undefined && m.key !== null;
  checkPair(id, hasKey, m.schema !== undefined);
  if (!hasKey) return undefined;
  if (!isSchema(m.schema))
    throw new TypeError(
      `${id}: meta.schema must be a Standard Schema v1 validator (Effect: Schema.toStandardSchemaV1(schema)), got ${shown(m.schema)}`,
    );
  return { key: parseKey(id, m.schema, m.key), schema: m.schema };
}

/** The meta the engine keeps, frozen: with options, their parsed frozen copy. */
export function parsedMeta(meta: PieceMeta): PieceMeta {
  const label = {
    ...(meta.id === undefined ? {} : { id: meta.id }),
    ...(meta.requires === undefined
      ? {}
      : { requires: Object.freeze([...meta.requires]) }),
  };
  const keyed = keyOf(meta.id ?? "a piece", meta);
  return Object.freeze(keyed === undefined ? label : { ...label, ...keyed });
}

/**
 * Attach data to a scorer; its options are parsed now. The result is a NEW
 * function: `fn` itself is never written to.
 *
 * @public
 */
export function scorer<V, In = unknown, C = unknown>(
  meta: PieceMeta,
  fn: (run: In, ctx: ScoreContext<C>) => Scored<V> | Promise<Scored<V>>,
): Scorer<V, In, C> {
  return Object.assign((run: In, ctx: ScoreContext<C>) => fn(run, ctx), {
    meta: parsedMeta(meta),
  });
}

/**
 * Attach data to an aggregator; its options are parsed now.
 *
 * @public
 */
export function aggregator<V, R, C = unknown>(
  meta: PieceMeta,
  fn: (samples: Samples<C, V>, info: ReduceInput) => R,
): Aggregator<V, R, C> {
  return Object.assign(
    (samples: Samples<C, V>, info: ReduceInput) => fn(samples, info),
    { meta: parsedMeta(meta) },
  );
}
