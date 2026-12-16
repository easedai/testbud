/**
 * The engine's `Samples`: the only collection a statistic takes. Every way to
 * narrow it returns another one the engine built, so a statistic never sees a
 * run set the engine did not count, and a copy (a spread, an array) is not one.
 *
 * A run with no usable value is a DROPPED run the engine counts, never a
 * value: NaN, ±Infinity or `undefined` anywhere in a score makes it errored,
 * a cannot-tell projection (`map`) makes it cannot-tell, and `filter` makes
 * it excluded with the reason given.
 *
 * Pure.
 */
import { sort, unique } from "remeda";
import { isCannotTell, isObject } from "./eval-kit.js";
import type { CaseSamples, Dropped, Sample, Scored } from "./eval-kit-types.js";

const MAX_DEPTH = 16;

/** The first of `xs` that `f` finds something in. */
const firstFound = <T>(
  xs: readonly T[],
  f: (x: T) => string | undefined,
): string | undefined =>
  xs.reduce<string | undefined>((found, x) => found ?? f(x), undefined);

const childPath = (parent: object, path: string, k: string): string =>
  Array.isArray(parent) ? path + `[${k}]` : `${path}.${k}`;

/** The first place a value holds NaN, ±Infinity or `undefined`, or undefined. */
export function badLeaf(
  x: unknown,
  path: string,
  depth = 0,
): string | undefined {
  if (x === undefined) return `${path} is undefined`;
  if (typeof x === "number")
    return Number.isFinite(x) ? undefined : `${path} is ${String(x)}`;
  if (!isObject(x) || depth > MAX_DEPTH) return undefined;
  return firstFound(Object.entries(x), ([k, v]) =>
    badLeaf(v, childPath(x, path, k), depth + 1),
  );
}

const lostAs = <C>(
  x: Sample<C, unknown>,
  reason: Dropped<C>["reason"],
  why: string,
): Dropped<C> => ({
  case: x.case,
  index: x.index,
  trial: x.trial,
  reason,
  why,
});

const errored = <C>(x: Sample<C, unknown>): readonly Dropped<C>[] => {
  const bad = badLeaf(x.value, "the score");
  return bad === undefined
    ? []
    : [lostAs(x, "errored", `${bad}: not evidence`)];
};

/**
 * The runs of one aggregate, owned by the engine.
 *
 * @public
 */
class EngineSamples<C, V> {
  readonly #engine = true;
  readonly scored: readonly Sample<C, V>[];
  readonly dropped: readonly Dropped<C>[];

  constructor(scored: readonly Sample<C, V>[], dropped: readonly Dropped<C>[]) {
    this.scored = Object.freeze(scored.filter((x) => errored(x).length === 0));
    this.dropped = Object.freeze([...dropped, ...scored.flatMap(errored)]);
    Object.freeze(this);
  }

  /** Whether `x` is a collection the engine built (a copy is not). */
  static is(x: unknown): x is EngineSamples<unknown, unknown> {
    return isObject(x) && #engine in x;
  }

  /** The runs whose case `keep` accepts; the others are not planned here. */
  where(keep: (c: C) => boolean): EngineSamples<C, V> {
    return new EngineSamples(
      this.scored.filter((x) => keep(x.case)),
      this.dropped.filter((x) => keep(x.case)),
    );
  }

  /** The scored runs `keep` accepts; the others become excluded runs, with `why`. */
  filter(
    keep: (x: Sample<C, V>) => boolean,
    why = "removed by samples.filter",
  ): EngineSamples<C, V> {
    const out = this.scored.filter((x) => !keep(x));
    return new EngineSamples(this.scored.filter(keep), [
      ...this.dropped,
      ...out.map((x) => lostAs(x, "excluded", why)),
    ]);
  }

  /** Each scored value projected; a cannot-tell projection becomes a cannot-tell run. */
  map<W>(f: (value: V, x: Sample<C, V>) => Scored<W>): EngineSamples<C, W> {
    const results = this.scored.map((x) => ({ x, v: f(x.value, x) }));
    return new EngineSamples(
      results.flatMap(({ x, v }) =>
        isCannotTell(v) ? [] : [{ ...x, value: v }],
      ),
      [
        ...this.dropped,
        ...results.flatMap(({ x, v }) =>
          isCannotTell(v) ? [lostAs(x, "cannot-tell", v.why)] : [],
        ),
      ],
    );
  }

  /** One collection per case, in case order. */
  byCase(): readonly CaseSamples<C, V>[] {
    const all: readonly (Sample<C, V> | Dropped<C>)[] = [
      ...this.scored,
      ...this.dropped,
    ];
    const indices = sort(unique(all.map((x) => x.index)), (a, b) => a - b);
    return indices.flatMap((index) => {
      const first = all.find((x) => x.index === index);
      return first === undefined
        ? []
        : [{ case: first.case, index, samples: this.#only(index) }];
    });
  }

  /** The runs of one case. */
  #only(index: number): EngineSamples<C, V> {
    return new EngineSamples(
      this.scored.filter((x) => x.index === index),
      this.dropped.filter((x) => x.index === index),
    );
  }
}

export type { EngineSamples };

/**
 * The engine's Samples over scored and dropped runs. A sample whose value is
 * unusable (NaN, ±Infinity or `undefined` anywhere) becomes an errored run.
 */
export const engineSamples = <C, V>(
  scored: readonly Sample<C, V>[],
  dropped: readonly Dropped<C>[],
): EngineSamples<C, V> => new EngineSamples(scored, dropped);

/** Whether `x` is a collection the engine built. */
export const isEngineSamples = (
  x: unknown,
): x is EngineSamples<unknown, unknown> => EngineSamples.is(x);
