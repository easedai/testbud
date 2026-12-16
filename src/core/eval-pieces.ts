/**
 * The COMBINATORS: plain functions over plain functions that build one score
 * piece from others. A user could have written every one of them: they import
 * only the kit (`scorer`, `aggregator`), so a built-in has no privilege.
 *
 * - records under the user's names: `summary` (aggregators → one record
 *   report);
 * - scorers: `passes` (a check as a boolean scorer), `onCase` (re-key a scorer
 *   onto a wider case);
 * - cases: `cross` (cases × variants: an A/B is this, not a concept);
 * - aggregators: `where` (a subset of cases), `groupBy` (one aggregate per
 *   label).
 *
 * "Cannot tell" passes THROUGH a combinator, never into a value.
 *
 * Pure.
 */
import { fromKeys, mapValues } from "remeda";
import { Schema } from "effect";
import { aggregator, scorer } from "./eval-kit.js";
import type {
  Aggregator,
  Capability,
  Check,
  InputReader,
  KeyData,
  PieceMeta,
  Samples,
  ScoreContext,
  Scorer,
} from "./eval-kit-types.js";

// ---------------------------------------------------------------- helpers

/** A combinator's key only folds the keys of pieces already built: nothing is left to parse. */
export const Derived = Schema.toStandardSchemaV1(Schema.Unknown);

/**
 * A member slot: any function with `meta`. Its call signature is the loosest
 * there is, so a generic built-in keeps its default case type; the extractors
 * below do the typing.
 */
type Piece = { readonly meta?: PieceMeta } & ((...args: never) => unknown);

const metaOf = (x: Piece): PieceMeta => x.meta ?? {};

/** Fold the children's data into a combinator's own: ids and keys nest, capabilities union. */
export function fold(
  id: string,
  children: Readonly<Record<string, Piece>>,
  extra?: KeyData,
): PieceMeta {
  const metas = Object.entries(children).map(
    ([k, c]) => [k, metaOf(c)] as const,
  );
  const requires: readonly Capability[] = [
    ...new Set(metas.flatMap(([, m]) => m.requires ?? [])),
  ];
  const of = Object.fromEntries(
    metas.map(([k, m]) => [k, { id: m.id ?? "fn", key: m.key ?? null }]),
  );
  return { id, key: { of, extra: extra ?? null }, requires, schema: Derived };
}

type Meet<T> = { [K in keyof T]: (x: T[K]) => void }[keyof T] extends (
  x: infer I,
) => void
  ? I
  : never;
type ReportOf<A> = A extends (s: never, info: never) => infer R ? R : never;
type SampleValueOf<A> = [A] extends [
  (s: Samples<never, infer V>, info: never) => unknown,
]
  ? V
  : never;
type SampleCaseOf<A> = [A] extends [
  (s: Samples<infer C, never>, info: never) => unknown,
]
  ? C
  : never;
type MembersValue<F> = Meet<{ [K in keyof F]: SampleValueOf<F[K]> }>;
type MembersSampleCase<F> = Meet<{ [K in keyof F]: SampleCaseOf<F[K]> }>;

// ---------------------------------------------------------------- records

/* eslint-disable no-redeclare -- TypeScript function overloads (the base
   no-redeclare rule, unlike @typescript-eslint/no-redeclare, flags them) */
/**
 * Several aggregators under the user's names → one aggregator whose value is
 * the record. Project a record score by field inside it
 * (`over("solved", rate())`).
 *
 * The typed signature is the contract; the implementation runs it over
 * members that all take the same samples.
 *
 * @param pieces - the aggregators, by field name
 *
 * @beta
 */
export function summary<const F extends { readonly [k: string]: Piece }>(
  pieces: F,
): Aggregator<
  MembersValue<F>,
  { readonly [K in keyof F]: ReportOf<F[K]> },
  MembersSampleCase<F>
>;
export function summary(
  pieces: Readonly<Record<string, Aggregator<unknown, unknown>>>,
): Aggregator<unknown, Readonly<Record<string, unknown>>> {
  return aggregator(fold("testbud:summary", pieces), (samples, info) =>
    mapValues(pieces, (p) => p(samples, info)),
  );
}
/* eslint-enable no-redeclare */

// ---------------------------------------------------------------- scorers

/**
 * A check as a boolean scorer: pass → true, fail → false, unknown → cannot
 * tell. The check's capabilities ride on the scorer.
 *
 * @param c - the check
 *
 * @beta
 */
export function passes<T, C = unknown>(c: Check<T>): Scorer<boolean, T, C> {
  return scorer<boolean, T, C>(
    {
      id: "testbud:passes",
      key: c.toJSON(),
      requires: c.requires ?? [],
      schema: Derived,
    },
    (run: T, ctx) => {
      const r = c.eval(run);
      return r.verdict === "unknown"
        ? ctx.cannotTell(r.why)
        : r.verdict === "pass";
    },
  );
}

/**
 * Re-key a scorer onto a wider case (an A/B wraps each case with its arm).
 *
 * @param s - the scorer over the narrow case
 * @param f - reads the narrow case from the wide one
 *
 * @beta
 */
export function onCase<V, In, C, D>(
  s: Scorer<V, In, C>,
  f: (d: D) => C,
): Scorer<V, In, D> {
  return scorer(
    fold("testbud:onCase", { s }),
    (run: In, ctx: ScoreContext<D>) =>
      s(run, {
        trial: ctx.trial,
        case: f(ctx.case),
        cannotTell: (why) => ctx.cannotTell(why),
        judge: (rubric, subject) => ctx.judge(rubric, subject),
      }),
  );
}

// ---------------------------------------------------------------- cases

/**
 * Cases × variants: every case once per variant.
 *
 * @param cases - the cases
 * @param variants - the variant labels (an A/B's arms)
 *
 * @beta
 */
export function cross<C, const A extends string>(
  cases: (io: InputReader) => readonly C[],
  variants: readonly A[],
): (io: InputReader) => readonly { readonly case: C; readonly arm: A }[] {
  return (io) =>
    cases(io).flatMap((c) => variants.map((arm) => ({ case: c, arm })));
}

// ---------------------------------------------------------------- aggregators

/**
 * Aggregate only the cases `keep` keeps; their dropped runs go with them.
 *
 * @param keep - which cases the aggregate is over
 * @param agg - the aggregator
 *
 * @beta
 */
export function where<V, R, C>(
  keep: (c: C) => boolean,
  agg: Aggregator<V, R, C>,
): Aggregator<V, R, C> {
  return aggregator(
    fold("testbud:where", { agg }),
    (samples: Samples<C, V>, info) => agg(samples.where(keep), info),
  );
}

/**
 * One aggregate per group, keyed by a label of the case. A group no case
 * carries is an aggregate over no run (unmeasured), never left out.
 *
 * @param key - the case's group label
 * @param groups - every group the report holds
 * @param agg - the aggregator per group
 *
 * @beta
 */
export function groupBy<V, R, C, const K extends string>(
  key: (c: C) => K,
  groups: readonly K[],
  agg: Aggregator<V, R, C>,
): Aggregator<V, Readonly<Partial<Record<K, R>>>, C> {
  return aggregator(
    fold("testbud:groupBy", { agg }, [...groups]),
    (samples: Samples<C, V>, info) =>
      fromKeys(groups, (g) =>
        agg(
          samples.where((c) => key(c) === g),
          info,
        ),
      ),
  );
}
