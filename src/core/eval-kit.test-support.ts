/**
 * Test support for the eval kit's tests: a run's usage, a sample, a context
 * a scorer is handed, and `untyped`, which hands a value to a typed function
 * the way a JavaScript caller would, past the types, so a test can plant what
 * the types forbid (an array for Samples, a key with no schema) without a
 * type assertion.
 */
import type {
  Dropped,
  EvalUsage,
  ObservedSkill,
  Sample,
  ScoreContext,
} from "./eval-kit-types.js";
import { cannotTell } from "./eval-kit.js";

/** A guard that always answers yes: the plant's way past the types. */
const lie = (_x: unknown): _x is never => true;

/** `x`, typed as whatever the caller under test expects (`never` fits every slot). */
export function untyped(x: unknown): never {
  if (lie(x)) return x;
  throw new Error("unreachable");
}

/** The own field `k` of `x`, or undefined: a typed read of untyped data. */
export const field = (x: unknown, k: string): unknown =>
  typeof x === "object" && x !== null
    ? Object.entries(x).find(([n]) => n === k)?.[1]
    : undefined;

/** An observed skill id, as an adapter reports it. */
export const observedSkill = (id: string): ObservedSkill => untyped(id);

/** A run's usage with every field reported. */
export const USAGE: EvalUsage = {
  costUsd: { state: "reported", value: 0.2 },
  durationMs: 1000,
  tokens: { state: "reported", value: { input: 1, output: 1 } },
};

/** One scored run of case `{ index }`. */
export const at = <V>(
  index: number,
  value: V,
  trial = 0,
): Sample<unknown, V> => ({
  case: { index },
  index,
  trial,
  value,
  usage: USAGE,
});

/** A scorer's context whose judge always scores 0. */
export const context = <C>(c: C, trial = 0): ScoreContext<C> => ({
  case: c,
  trial,
  cannotTell,
  judge: () => Promise.resolve(0),
});

/** A run's usage: the cost reported, or not (`undefined`), and its duration. */
export const usageOf = (
  cost: number | undefined,
  durationMs = 1000,
): EvalUsage => ({
  costUsd:
    cost === undefined
      ? { state: "unreported", why: "the harness reported no total_cost_usd" }
      : { state: "reported", value: cost },
  durationMs,
  tokens: { state: "unreported", why: "x" },
});

/** Scored runs of one case, one per value, indexed from `at.from`. */
export const runs = <C, V>(
  c: C,
  values: readonly V[],
  at: { readonly from?: number; readonly u?: EvalUsage } = {},
): Sample<C, V>[] =>
  values.map((value, i) => ({
    case: c,
    index: (at.from ?? 0) + i,
    trial: 0,
    value,
    usage: at.u ?? usageOf(0.2),
  }));

/** One errored planned run. */
export const errored = <C>(c: C, index: number): Dropped<C> => ({
  case: c,
  index,
  trial: 0,
  reason: "errored",
  why: "rate limit",
});

/** `n` copies of `v`. */
export const times = <V>(n: number, v: V): V[] =>
  Array.from({ length: n }, () => v);
