/**
 * The author test kit: reduce recorded samples and dropped runs through an
 * aggregator exactly as the engine does, so a user can unit-test a statistic
 * or a report without a model run.
 *
 * It builds the engine's `Samples` (a sample whose value holds NaN, ±Infinity
 * or `undefined` becomes an errored run), hands the aggregator a bill counted
 * from the samples' own usage (a dropped run reported nothing, never 0), and
 * applies the report rule at run time: a number or a boolean outside a Stat
 * throws, because a number with no coverage beside it can be a number
 * invented from runs that left no evidence.
 *
 * Pure.
 */
import { BILL, cannotTell, isObject } from "./eval-kit.js";
import { engineSamples } from "./eval-samples.js";
import { isStat } from "./eval-stat.js";
import type {
  Aggregator,
  Dropped,
  EvalUsage,
  InputReader,
  Reported,
  Sample,
  UsageSummary,
} from "./eval-kit-types.js";

const NO_INPUTS: InputReader = {
  skillNames: () => [],
  pluginName: () => "",
  read: () => "",
  skillIds: () => [],
};

const reportedOf = <T>(
  usages: readonly (EvalUsage | undefined)[],
  read: (u: EvalUsage) => Reported<T>,
): readonly T[] =>
  usages.flatMap((u) => {
    const r = u === undefined ? undefined : read(u);
    return r?.state === "reported" ? [r.value] : [];
  });

const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);

/** The bill: totals over the runs that REPORTED each field, and how many reported nothing. */
export function billOf(
  usages: readonly (EvalUsage | undefined)[],
): UsageSummary {
  const cost = reportedOf<number>(usages, (u) => u.costUsd);
  const tokens = reportedOf<{
    readonly input: number;
    readonly output: number;
  }>(usages, (u) => u.tokens);
  const timed = usages.flatMap((u) => (u === undefined ? [] : [u.durationMs]));
  return Object.freeze({
    [BILL]: true as const,
    runs: usages.length,
    totalCostUsd: sum(cost),
    costUnreportedRuns: usages.length - cost.length,
    totalDurationMs: sum(timed),
    totalInputTokens: sum(tokens.map((t) => t.input)),
    totalOutputTokens: sum(tokens.map((t) => t.output)),
    tokensUnreportedRuns: usages.length - tokens.length,
  });
}

/** Whether the report rule stops at `x`: not an object, a Stat, or the bill. */
const opaque = (x: unknown, bill: object): boolean =>
  !isObject(x) || isStat(x) || x === bill;

/** The path of a bare number or boolean outside a Stat, the bill excepted. */
function bareNumberPath(
  x: unknown,
  path: string,
  bill: object,
): string | undefined {
  if (typeof x === "number" || typeof x === "boolean") return path;
  if (opaque(x, bill) || !isObject(x)) return undefined;
  const list = Array.isArray(x);
  return Object.entries(x).reduce<string | undefined>(
    (found, [k, v]) =>
      found ?? bareNumberPath(v, list ? path + "[]" : `${path}.${k}`, bill),
    undefined,
  );
}

/**
 * Reduce recorded samples and dropped runs through `agg` as the engine does.
 * A number or a boolean in the report outside a Stat throws.
 * The aggregator reads no declared inputs here (`info.io` reads nothing).
 *
 * @param agg - the aggregator (a statistic, or a whole report)
 * @param samples - the scored runs
 * @param dropped - the planned runs that produced no sample
 *
 * @beta
 */
export function runReport<V, R, C>(
  agg: Aggregator<V, R, C>,
  samples: readonly Sample<C, V>[],
  dropped: readonly Dropped<C>[],
): R {
  const usage = billOf([
    ...samples.map((x) => x.usage),
    ...dropped.map(() => undefined),
  ]);
  const r = agg(engineSamples(samples, dropped), {
    trials: 0,
    usage,
    io: NO_INPUTS,
    cannotTell,
  });
  const bad = bareNumberPath(r, "report", usage);
  if (bad !== undefined)
    throw new TypeError(
      `${bad} is a number outside a Stat: build it with stat(meta, fn), which reads "unmeasured" when no run left evidence`,
    );
  return r;
}
