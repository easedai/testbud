/**
 * The one statistic type, `Stat`, and `stat()`, the one way to build it.
 *
 * A statistic over no scored run is UNMEASURED, never 0: `stat()` never calls
 * its function on an empty sample, and a result holding NaN, ±Infinity,
 * `undefined` or "cannot tell" is unmeasured too. The engine counts the
 * coverage (per stratum, for an A/B arm), and `need()` refuses a value that
 * stands on fewer runs than the caller accepts by name.
 *
 * A Stat's reading lives in a private field: a spread or a JSON copy carries
 * none of it, and reading `.value` throws with the way to read it.
 *
 * Pure.
 */
import { hasAtLeast, sort, unique } from "remeda";
import { isCannotTell, isObject, parsedMeta } from "./eval-kit.js";
import { badLeaf, isEngineSamples } from "./eval-samples.js";
import type {
  Aggregator,
  Coverage,
  Dropped,
  NonEmpty,
  PieceMeta,
  ReadAStatInAClaim,
  ReduceInput,
  Sample,
  Samples,
  Scored,
} from "./eval-kit-types.js";

type Counts = Omit<Coverage, "strata">;
type Reading<T> =
  | { readonly state: "measured" | "partial"; readonly value: T }
  | { readonly state: "unmeasured"; readonly why: string };

const sentence = (of: string): string =>
  `${of} is a Stat: read it with stat.need(), or stat.need({ missing }) to accept a share of missing runs; a run with no evidence never reads as a number`;

const countsLine = (c: Counts): string =>
  `${String(c.planned - c.scored)} of ${String(c.planned)} planned runs (${String(c.errored)} errored, ${String(c.cannotTell)} cannot tell, ${String(c.excluded)} excluded)`;

const missingShare = (c: Counts): number => (c.planned - c.scored) / c.planned;

function checkShare(share: number): void {
  if (!(share >= 0 && share < 1))
    throw new RangeError(
      `stat.need({ missing }) takes a share 0 <= missing < 1, got ${String(share)}`,
    );
}

/** The first stratum (the pooled count first) missing more than `share`. */
function overShare(
  coverage: Coverage,
  share: number,
): readonly [string, Counts] | undefined {
  const parts: readonly (readonly [string, Counts])[] = [
    ["", coverage],
    ...Object.entries(coverage.strata ?? {}),
  ];
  return parts.find(([, c]) => missingShare(c) > share);
}

/** A share as the advice prints it, rounded UP so the advised value accepts it. */
const roundedUp = (share: number): string =>
  (Math.ceil(share * 100) / 100).toFixed(2);

const where = (label: string): string =>
  label === "" ? "" : ` in stratum "${label}"`;

/**
 * A statistic with its coverage; its value is read with `need()`.
 *
 * @public
 */
class Stat<T> {
  readonly #reading: Reading<T>;
  readonly of: string;
  readonly coverage: Coverage;

  constructor(of: string, coverage: Coverage, reading: Reading<T>) {
    this.of = of;
    this.coverage = Object.freeze(coverage);
    this.#reading = reading;
    Object.freeze(this);
  }

  /** Whether `x` is a Stat built by `stat()`. */
  static is(x: unknown): x is Stat<unknown> {
    return isObject(x) && #reading in x;
  }

  /** Never read: a Stat is gated by a claim, or read with `need()`. */
  get kind(): ReadAStatInAClaim {
    throw new TypeError(sentence(this.of));
  }

  /** Never read: a Stat is gated by a claim, or read with `need()`. */
  get value(): ReadAStatInAClaim {
    throw new TypeError(sentence(this.of));
  }

  /**
   * The value, for a script; it throws unless every planned run was scored,
   * or `tolerate.missing` (0 ≤ x < 1) accepts that share in every stratum.
   */
  need(tolerate?: { readonly missing: number }): T {
    const share = tolerate?.missing ?? 0;
    checkShare(share);
    const r = this.#reading;
    if (r.state === "unmeasured")
      throw new Error(`${this.of} is unmeasured: ${r.why}`);
    const over = overShare(this.coverage, share);
    if (over !== undefined)
      throw new Error(
        `${this.of} has no evidence for ${countsLine(over[1])}${where(over[0])}; stat.need({ missing: ${roundedUp(missingShare(over[1]))} }) accepts that share by name`,
      );
    return r.value;
  }

  /** The report's JSON: `value` only when every planned run was scored. */
  toJSON(): Readonly<Record<string, unknown>> {
    const base = { of: this.of, coverage: this.coverage };
    const r = this.#reading;
    switch (r.state) {
      case "unmeasured":
        return { ...base, state: r.state, why: r.why };
      case "partial":
        return { ...base, state: r.state, valueOverScored: r.value };
      case "measured":
        return { ...base, state: r.state, value: r.value };
    }
  }
}

export type { Stat };

/** Whether `x` is a Stat built by `stat()`. */
export const isStat = (x: unknown): x is Stat<unknown> => Stat.is(x);

/** The path of a Stat inside a value, or undefined. */
function statInside(x: unknown, path: string, depth = 0): string | undefined {
  if (!isObject(x) || depth > 16) return undefined;
  if (Stat.is(x)) return path;
  return Object.entries(x).reduce<string | undefined>(
    (found, [k, v]) =>
      found ??
      statInside(
        v,
        Array.isArray(x) ? path + `[${k}]` : `${path}.${k}`,
        depth + 1,
      ),
    undefined,
  );
}

type AnySample = Sample<unknown, unknown>;
type AnyDropped = Dropped<unknown>;

const countOf = (
  scored: readonly AnySample[],
  dropped: readonly AnyDropped[],
): Counts => {
  const by = (r: AnyDropped["reason"]): number =>
    dropped.filter((d) => d.reason === r).length;
  return {
    planned: scored.length + dropped.length,
    scored: scored.length,
    errored: by("errored"),
    cannotTell: by("cannot-tell"),
    excluded: by("excluded"),
  };
};

/** The coverage, and per stratum when `strata` labels each case. */
function coverageOf<C>(
  samples: Samples<C, unknown>,
  strata?: (c: C) => string,
): Coverage {
  const base = countOf(samples.scored, samples.dropped);
  if (strata === undefined) return base;
  const all = [...samples.scored, ...samples.dropped];
  const labels = sort(unique(all.map((x) => strata(x.case))), (a, b) =>
    a.localeCompare(b),
  );
  const per = (l: string): Counts =>
    countOf(
      samples.scored.filter((x) => strata(x.case) === l),
      samples.dropped.filter((x) => strata(x.case) === l),
    );
  return {
    ...base,
    strata: Object.fromEntries(labels.map((l) => [l, per(l)])),
  };
}

/** What a statistic's result reads as: unmeasured unless every leaf is a finite value. */
function readingOf<T>(of: string, partial: boolean, v: Scored<T>): Reading<T> {
  const nested = statInside(v, "value");
  if (nested !== undefined)
    throw new TypeError(
      `${of}: ${nested} is a Stat; a statistic's value is data. Put the inner Stat beside it in the report (summary({ ... })), never inside`,
    );
  if (isCannotTell(v)) return { state: "unmeasured", why: v.why };
  const bad = badLeaf(v, "value");
  if (bad !== undefined)
    return {
      state: "unmeasured",
      why: `${bad}: the statistic has no value over these runs`,
    };
  return { state: partial ? "partial" : "measured", value: v };
}

const noneScored = (c: Coverage, dropped: readonly AnyDropped[]): string => {
  const first = dropped.at(0);
  const why = first === undefined ? "" : `: ${first.why}`;
  return `no planned run was scored (${String(c.errored)} errored, ${String(c.cannotTell)} cannot tell, ${String(c.excluded)} excluded${why})`;
};

function refuseCopy(of: string, x: unknown): never {
  throw new TypeError(
    `${of} takes the engine's Samples, not ${Array.isArray(x) ? "an array" : typeof x}: narrow them with samples.where(keep) or samples.filter(keep, why), never a copy`,
  );
}

/** What a statistic computes, over a non-empty sample. */
type StatFn<V, T, C> = (
  scored: NonEmpty<Sample<C, V>>,
  from: Samples<C, V>,
  info: ReduceInput,
) => Scored<T>;

/**
 * The one way to build a statistic. It takes the engine's `Samples` (never an
 * array), counts the coverage, and calls `fn` only when a run was scored. A
 * result holding NaN, ±Infinity, `undefined` or "cannot tell" is unmeasured.
 * `strata` (an A/B arm) counts the coverage per stratum too.
 *
 * @public
 */
export function stat<V, T, C = unknown>(
  meta: PieceMeta,
  fn: StatFn<V, T, C>,
  strata?: (c: C) => string,
): Aggregator<V, Stat<T>, C> {
  const parsed = parsedMeta(meta);
  return Object.assign(measure(parsed.id ?? "a statistic", fn, strata), {
    meta: parsed,
  });
}

/** The statistic's run: coverage first, `fn` only over a non-empty sample. */
function measure<V, T, C>(
  of: string,
  fn: StatFn<V, T, C>,
  strata?: (c: C) => string,
): (samples: Samples<C, V>, info: ReduceInput) => Stat<T> {
  return (samples, info) => {
    if (!isEngineSamples(samples)) refuseCopy(of, samples);
    const coverage = coverageOf(samples, strata);
    const scored = samples.scored;
    if (!hasAtLeast(scored, 1))
      return new Stat<T>(of, coverage, {
        state: "unmeasured",
        why: noneScored(coverage, samples.dropped),
      });
    const partial = coverage.scored < coverage.planned;
    return new Stat(
      of,
      coverage,
      readingOf(of, partial, fn(scored, samples, info)),
    );
  };
}
