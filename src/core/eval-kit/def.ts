/**
 * THE EVAL: one object whose fields are the pieces (cases, trials, task,
 * score, report, assert), and its ONE parse.
 *
 * The parse runs at `defineEval` and again at the engine boundary for a
 * definition that skipped it (a JavaScript runner of its own): trials a whole
 * number >= 1, `missing` a share that can accept at least one lost run, each
 * piece a function, and no key the definition does not know. A piece's own
 * options are not here: each piece parsed its own when it was built.
 */
import * as Schema from "effect/Schema";
import type { CannotTell, Scored } from "./cannot-tell.js";
import type { Claims, GateView } from "./gate-types.js";
import { withMeta, type ParsedMeta, type PieceMeta } from "./piece.js";
import type { RunRequest, Run } from "./run.js";
import type { Samples, InputReader, ReduceInput } from "./samples.js";
import { inertWhy, Share } from "./share.js";

/**
 * What a scorer gets beside the run.
 *
 * @public
 */
export interface ScoreContext<C> {
  readonly case: C;
  readonly trial: number;
  /** The run left no evidence for this score. */
  cannotTell(why: string): CannotTell;
}

/**
 * SCORER: one run → one value, or "cannot tell". `In` is the part of the run
 * it reads (a built-in reads `Pick<Run, "skills">`), so it fits any run that
 * has it.
 *
 * @public
 */
export type Scorer<V, C = unknown, In = Run> = ((
  run: In,
  ctx: ScoreContext<C>,
) => Scored<V> | Promise<Scored<V>>) & {
  readonly meta?: ParsedMeta;
};

/**
 * AGGREGATOR: every sample → the report.
 *
 * @public
 */
export type Aggregator<V, R, C = unknown> = ((
  samples: Samples<C, V>,
  info: ReduceInput,
) => R) & {
  readonly meta?: ParsedMeta;
};

/** The eval, as declared. */
export interface EvalDef<C, V, R> {
  /** Names the lock file. */
  readonly name?: string;
  /**
   * The eval lock's settings: `env` names each environment variable the
   * result depends on (a value read in `task` or `score`), so `--check` goes
   * stale when one changes. Never name a secret: a hash of a short value can
   * be guessed.
   */
  readonly lock?: { readonly env?: readonly string[] };
  readonly cases: (io: InputReader) => readonly C[];
  /** Repetitions per case: required, a whole number >= 1. */
  readonly trials: number;
  /** The model every run uses unless its request names one; wins over `defaultModel`. */
  readonly model?: string;
  /**
   * The model a battery prefers (`triggerRate` sets one): used where neither a
   * request nor `model` names one, and never on a harness that picks its own.
   * A separate key from `model`, so an author's `model` wins wherever it is
   * written, before or after the spread.
   */
  readonly defaultModel?: string;
  readonly effort?: string | number;
  readonly task: (c: C, io: InputReader) => RunRequest;
  readonly score: Scorer<V, C>;
  readonly report: Aggregator<V, R, C>;
  /** The gate: claims over the report's statistics, judged by the engine. */
  readonly assert?: (report: GateView<R>) => Claims;
  /**
   * The share of planned runs PER CASE that may leave no evidence before the
   * eval fails. Default 0: a lost run fails the eval loudly.
   */
  readonly missing?: number;
  readonly skipIf?: () => string | undefined;
  readonly concurrency?: number;
  readonly maxCostUsd?: number;
  /** Where each run's agent runs: today's eval `env`, parsed by the runner. */
  readonly env?: unknown;
  /** The runs' sandbox: today's eval `sandbox`, parsed by the runner. */
  readonly sandbox?: unknown;
  /** Let `run.sh` run on the host where the trial has no sandbox. */
  readonly unconfinedSh?: { readonly reason: string };
}

const shown = (x: unknown): string =>
  typeof x === "string" ? JSON.stringify(x) : String(x);

const fn = (what: string) =>
  Schema.Unknown.check(
    Schema.makeFilter((u) =>
      typeof u === "function"
        ? undefined
        : `${what} must be a function, got ${shown(u)}`,
    ),
  );

const Reason = Schema.String.check(
  Schema.makeFilter((x) =>
    x.trim().length > 0 ? undefined : "a reason must not be blank",
  ),
);

const DefSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  lock: Schema.optional(
    Schema.Struct({ env: Schema.optional(Schema.Array(Schema.String)) }),
  ),
  cases: fn("cases"),
  task: fn("task"),
  score: fn("score"),
  report: fn("report"),
  trials: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  missing: Schema.optional(Share),
  assert: Schema.optional(fn("assert")),
  model: Schema.optional(Schema.String),
  defaultModel: Schema.optional(Schema.String),
  effort: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
  skipIf: Schema.optional(fn("skipIf")),
  concurrency: Schema.optional(
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  ),
  maxCostUsd: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  env: Schema.optional(Schema.Unknown),
  sandbox: Schema.optional(Schema.Unknown),
  unconfinedSh: Schema.optional(Schema.Struct({ reason: Reason })),
}).check(Schema.makeFilter((d) => inertWhy(d.missing ?? 0, d.trials)));

const PARSED = new WeakSet();

/** The definition's keys, the ones that tell the new form from the old. */
export const DEF_KEYS = ["cases", "task", "score", "report"] as const;

/** Whether `x` declares the six-concept form (`cases`, `task`, `score`, `report`). */
export const isKitDef = (x: unknown): boolean =>
  typeof x === "object" &&
  x !== null &&
  DEF_KEYS.some((k) => Object.hasOwn(x, k));

/** Parse `def` once; throws a TypeError naming what is wrong. */
export function parseDef(def: unknown): void {
  if (typeof def !== "object" || def === null)
    throw new TypeError(
      `defineEval takes the eval's definition, an object; got ${shown(def)}`,
    );
  if (PARSED.has(def)) return;
  // String keys only: a runner's brand on the definition is a symbol, not a field.
  const r = Schema.decodeUnknownExit(DefSchema, { onExcessProperty: "error" })(
    Object.fromEntries(Object.entries(def)),
  );
  if (r._tag === "Failure")
    throw new TypeError(
      `definition: ${String(r.cause).replace(/\n\s*/g, " ")}`,
    );
  PARSED.add(def);
}

/**
 * Attach data to a scorer; its options are parsed now, when it is built.
 *
 * @public
 */
export const scorer = <V, C = unknown, In = Run>(
  meta: PieceMeta,
  f: (run: In, ctx: ScoreContext<C>) => Scored<V> | Promise<Scored<V>>,
): Scorer<V, C, In> => withMeta(meta, f);

/**
 * Attach data to an aggregator; its options are parsed now, when it is built.
 *
 * @public
 */
export const aggregator = <V, R, C = unknown>(
  meta: PieceMeta,
  f: (samples: Samples<C, V>, info: ReduceInput) => R,
): Aggregator<V, R, C> => withMeta(meta, f);
