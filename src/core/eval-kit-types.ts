/**
 * STAND-IN, not the kit. The eval batteries (`abTest`, `triggerRate`) are built
 * beside the kit's engine and its pieces, which other branches of the same
 * change are writing. This file is a snapshot of those pieces, copied so the
 * batteries compile and their tests run here; it is replaced by the real
 * modules when the branches meet. Every name below keeps the name and the
 * signature of the module it was copied from:
 *
 * - types: `eval-kit-types.ts`;
 * - the kernel (`scorer`, `aggregator`, `stat`, `engineSamples`, `frozenCopy`): `eval-kit.ts`;
 * - the combinators (`summary`, `passes`, `onCase`, `cross`, `where`, `groupBy`, `Derived`): `eval-pieces.ts`;
 * - the statistics (`rate`, `usage`, `abDelta`, `metric`, `typed`, `isNumOrBool`): `eval-statistics.ts`, `eval-stats.ts`, `t-distribution.ts`.
 *
 * Three additions have no home in those modules yet, and are listed where they
 * stand: `InputReader.skillIds`, `RunRequest`, `EvalParts`. Two edits to the
 * copy: `RunRequest.settings` is JSON data (`KeyData`), and `scorer`,
 * `aggregator`, `stat` and the types `testbud/eval` names carry the `@public`
 * tag it needs, and `Interval` is the one in `./evidence.ts`, which
 * `testbud/eval` already exports, rather than a copy of it.
 */
import { fromKeys } from "remeda";
import { Effect, Schema } from "effect";
import { wilson as wilsonInterval, type Interval } from "./evidence.js";

// ====================================================================== eval-kit-types.ts
/**
 * The eval kit's TYPES: what a scorer, an aggregator and a statistic read and
 * return, and the run they score. One home for every type the score pieces
 * (`eval-pieces.ts`, `eval-scorers.ts`, `eval-statistics.ts`) and the
 * engine kernel (`eval-kit.ts`) share, so none is declared twice.
 *
 * WHY "CANNOT TELL" IS A TAG AND NOT A NULL: a run can lack evidence for a
 * fact (an adapter that does not observe skill firing, a harness that reports
 * no cost) and a scorer can also legitimately score `null` ("no skill fired").
 * The two are different facts, so the type names them apart: `CannotTell` is a
 * frozen `{ "~cannotTell": true, why }` made only through a context
 * (`ctx.cannotTell`, `info.cannotTell`), and the engine counts it as a lost run,
 * never as a value.
 *
 * Pure: types only.
 */

declare const observedBrand: unique symbol;
/**
 * A string the harness observed (a path, a host, a skill id), never one the author wrote.
 *
 * @public
 */
export type Observed<K extends string> = string & {
  readonly [observedBrand]: K;
};
/** A path the agent touched, as the harness observed it. */
export type ObservedPath = Observed<"path">;
/**
 * A host the agent reached, as the egress proxy observed it.
 *
 * @public
 */
export type ObservedHost = Observed<"host">;
/** A skill id as it fired, as the adapter observed it. */
export type ObservedSkill = Observed<"skill">;

declare const agentBrand: unique symbol;
/**
 * Text the AGENT produced (its reply, a file it wrote, a command's stdout).
 *
 * @public
 */
export type AgentText = string & { readonly [agentBrand]: true };

/** A fact the harness writes, or why it did not; never a 0 for "not reported". */
export type Reported<T> =
  | { readonly state: "reported"; readonly value: T }
  | { readonly state: "unreported"; readonly why: string };

/**
 * What one run spent. `costUsd` and `tokens` are the harness's report;
 * `durationMs` is the engine's own wall clock, so every run has one.
 */
export interface EvalUsage {
  readonly costUsd: Reported<number>;
  readonly durationMs: number;
  readonly tokens: Reported<{
    readonly input: number;
    readonly output: number;
  }>;
}

declare const BILL: unique symbol;
/**
 * What the eval spent: totals over every run, and per field how many runs
 * reported nothing. No mean lives here: a mean over runs is the `usage()`
 * statistic, over scored runs, with its coverage.
 *
 * @public
 */
export interface Bill {
  readonly runs: number;
  readonly totalCostUsd: number;
  readonly costUnreportedRuns: number;
  readonly totalDurationMs: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly tokensUnreportedRuns: number;
}
/**
 * The engine's bill, branded: only the engine makes one.
 *
 * @public
 */
export type UsageSummary = Bill & { readonly [BILL]: true };

/**
 * Lock-key data: what a piece's `key` may hold.
 *
 * @public
 */
export type KeyData =
  | string
  | number
  | boolean
  | null
  | undefined
  | RegExp
  | readonly KeyData[]
  | { readonly [k: string]: KeyData };

/**
 * Declared inputs, read at plan or reduce time.
 *
 * @public
 */
export interface InputReader {
  /** Skill names under a plugin dir, as the eval's harness adapter lays them out. */
  skillNames(pluginDir: string): readonly string[];
  /** The plugin's name from its manifest, as the adapter reads it. */
  pluginName(pluginDir: string): string;
  /** A declared file's text. */
  read(path: string): string;
  /**
   * ADDITION (no home yet): the plugin's skills, each spelled as it FIRES on
   * the eval's harness, read through its adapter: `<plugin>:<skill>` on Claude
   * Code, the skill's directory name on Codex. A battery that spelled the id
   * itself would hard-code one harness, and on the other a skill that exists
   * would never match, so every run would read "did not fire".
   */
  skillIds(pluginDir: string): readonly string[];
}

/** A list of facts the harness either observed or cannot observe. */
export type Facts<T> =
  | { readonly observable: true; readonly items: readonly T[] }
  | {
      readonly observable: false;
      readonly harness: string;
      readonly why: string;
    };
/** One skill that fired. */
export interface SkillFire {
  readonly id: ObservedSkill;
}
/** Which skills fired, as the adapter can tell; never "none fired" when it cannot tell. */
export type SkillFacts =
  | { readonly observable: true; readonly fired: readonly SkillFire[] }
  | {
      readonly observable: false;
      readonly harness: string;
      readonly why: string;
    };
/** What a workspace run changed. */
export interface TrialWorkspaceView {
  changed(): readonly ObservedPath[];
}
/** One tool call the agent made. */
export interface ToolCall {
  readonly name: string;
  readonly input: unknown;
  readonly result: AgentText;
}
/**
 * What `run.sh` saw: only a command that RAN has an exit code.
 *
 * @public
 */
export type ShResult =
  | {
      readonly state: "exited";
      readonly exitCode: number;
      readonly stdout: AgentText;
    }
  | { readonly state: "timed-out"; readonly afterMs: number }
  | { readonly state: "killed"; readonly signal: string }
  | { readonly state: "not-started"; readonly why: string };
/**
 * What a test runner reported in its JUnit XML.
 *
 * @public
 */
export type TestReport =
  | { readonly state: "absent" }
  | { readonly state: "unreadable"; readonly why: string }
  | {
      readonly state: "read";
      readonly cases: readonly {
        readonly id: string;
        readonly outcome: "passed" | "failed" | "skipped";
      }[];
    };
/**
 * One finished agent run, as a scorer reads it.
 *
 * @public
 */
export interface Run {
  readonly toolCalls: readonly ToolCall[];
  readonly output: AgentText;
  readonly replies: Facts<AgentText>;
  readonly turns: Reported<number>;
  readonly skills: SkillFacts;
  readonly cwd: string;
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly usage: EvalUsage;
  readonly egress: Facts<ObservedHost>;
  file(path: string): AgentText | null;
  sh(command: string): ShResult;
  /** A test command in the final tree, and the JUnit report it wrote at `report`. */
  tests(
    command: string,
    report: string,
  ): { readonly sh: ShResult; readonly report: TestReport };
}

/**
 * The run left no evidence for the fact. Made only through a context.
 *
 * @public
 */
export interface CannotTell {
  readonly "~cannotTell": true;
  readonly why: string;
}
/**
 * A value, or "cannot tell".
 *
 * @public
 */
export type Scored<V> = V | CannotTell;

/**
 * What an engine adapter may be asked to provide. Open set.
 *
 * @public
 */
export type Capability =
  | "skillFiring"
  | "workspace"
  | "egress"
  | "hookFiring"
  | (string & {});
/**
 * What every piece carries: a label and the capabilities it needs.
 *
 * @public
 */
export interface PieceLabel {
  /** `testbud:<x>` for built-ins, `<pkg>:<x>` for third parties. */
  readonly id?: string;
  /** Capabilities the eval's adapter must declare. */
  readonly requires?: readonly Capability[];
}
/**
 * Standard Schema v1, the part a piece's builder calls.
 *
 * @public
 */
export interface KeySchema {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) =>
      | { readonly value: unknown; readonly issues?: undefined }
      | {
          readonly issues: readonly {
            readonly message: string;
            readonly path?: readonly (
              | PropertyKey
              | { readonly key: PropertyKey }
            )[];
          }[];
        }
      | Promise<unknown>;
  };
}
/**
 * Data a piece carries: no options, or its options WITH the schema that
 * parses them when the piece is built. A key without a schema does not
 * compile, and is refused at run time.
 *
 * @public
 */
export type PieceMeta = PieceLabel &
  (
    | { readonly key?: undefined; readonly schema?: undefined }
    | { readonly key: KeyData; readonly schema: KeySchema }
  );

/**
 * What a scorer is handed beside the run.
 *
 * @public
 */
export interface ScoreContext<C> {
  readonly case: C;
  readonly trial: number;
  /** The run left no evidence for this score. */
  cannotTell(why: string): CannotTell;
  /** LLM-as-judge through the engine. */
  judge(rubric: string, subject: string): Promise<number>;
}
/**
 * One finished run → one value.
 *
 * @public
 */
export interface Scorer<V, In = Run, C = unknown> {
  (run: In, ctx: ScoreContext<C>): Scored<V> | Promise<Scored<V>>;
  readonly meta?: PieceMeta;
}

/**
 * One scored run.
 *
 * @public
 */
export interface Sample<C, V> {
  readonly case: C;
  /** Index of the case in `cases()`. */
  readonly index: number;
  readonly trial: number;
  readonly value: V;
  readonly usage: EvalUsage;
}
/**
 * A planned run that produced no sample, with its reason.
 *
 * @public
 */
export interface Dropped<C> {
  readonly case: C;
  readonly index: number;
  readonly trial: number;
  readonly reason: "cannot-tell" | "errored" | "excluded";
  readonly why: string;
}
declare const SAMPLES: unique symbol;
/**
 * The planned runs of one aggregate, owned by the engine. Every way to narrow
 * it returns another, so a statistic never sees a run set the engine did not
 * count. A spread copy is not one (it drops the private field).
 *
 * @public
 */
export declare class EngineSamples<C, V> {
  private constructor();
  #engine: true;
  readonly [SAMPLES]: true;
  readonly scored: readonly Sample<C, V>[];
  readonly dropped: readonly Dropped<C>[];
  where(keep: (c: C) => boolean): Samples<C, V>;
  filter(keep: (x: Sample<C, V>) => boolean, why?: string): Samples<C, V>;
  map<W>(f: (value: V, x: Sample<C, V>) => Scored<W>): Samples<C, W>;
  byCase(): readonly CaseSamples<C, V>[];
}
/**
 * The engine's samples.
 *
 * @public
 */
export type Samples<C, V> = EngineSamples<C, V>;
/**
 * One case's runs.
 *
 * @public
 */
export interface CaseSamples<C, V> {
  readonly case: C;
  readonly index: number;
  readonly samples: Samples<C, V>;
}
/**
 * What an aggregator is handed beside the samples.
 *
 * @public
 */
export interface ReduceInput {
  readonly trials: number;
  readonly usage: UsageSummary;
  readonly io: InputReader;
  cannotTell(why: string): CannotTell;
}
/**
 * Every sample → one value (the report, or a part of it).
 *
 * @public
 */
export type Aggregator<V, R, C = unknown> = ((
  samples: Samples<C, V>,
  info: ReduceInput,
) => R) & { readonly meta?: PieceMeta };

/**
 * How many planned runs a statistic stands on, counted by the engine.
 *
 * @public
 */
export interface Coverage {
  readonly planned: number;
  readonly scored: number;
  readonly errored: number;
  readonly cannotTell: number;
  readonly excluded: number;
  readonly strata?: Readonly<Record<string, Omit<Coverage, "strata">>>;
}
declare const STAT: unique symbol;
/**
 * What a gate meets when it reaches for a Stat's value directly.
 *
 * @public
 */
export interface ReadAStatInAClaim {
  readonly "gate a Stat with a claim, atLeast(stat, v => v.rate, 0.8): the engine judges it, and a run with no evidence never reads as a number": never;
}
/**
 * A statistic, built only by `stat()`: it always carries its coverage and is
 * never computed over zero samples. `need()` returns the value to a script.
 *
 * @public
 */
export interface Stat<T> {
  readonly [STAT]: T;
  readonly coverage: Coverage;
  readonly of: string;
  readonly kind: ReadAStatInAClaim;
  readonly value: ReadAStatInAClaim;
  /**
   * The value, for a script; it throws unless every planned run was scored,
   * or `tolerate.missing` (0 ≤ x < 1) accepts that share in every stratum.
   */
  need(tolerate?: { readonly missing: number }): T;
}
/** A non-empty list. */
export type NonEmpty<T> = readonly [T, ...T[]];

/** A Wilson or other interval over a count: the one `testbud/eval` already names. */
export type { Interval };

/** The per-run check vocabulary's result. */
export type CheckResult =
  | {
      readonly verdict: "pass" | "fail";
      readonly score: number;
      readonly message: string;
    }
  | {
      readonly verdict: "unknown";
      readonly message: string;
      readonly harness: string;
      readonly why: string;
    };
/** A per-run predicate, as `passes` reads it. */
export interface Check<T> {
  readonly kind: string;
  readonly requires?: readonly Capability[];
  readonly eval: (target: T) => CheckResult;
  toJSON(): KeyData;
}

// ====================================================================== eval-kit.ts
/**
 * The eval kit's KERNEL: what every score piece is built from. `scorer()` and
 * `aggregator()` attach data to a function, `stat()` builds the one statistic
 * type, and the engine's `Samples` is the only collection a statistic takes.
 *
 * Three rules hold here so no piece has to remember them:
 * - a piece's options are PARSED when it is built: a keyed piece names the
 *   schema that parses its key, an unknown option is refused (a schema that
 *   strips it is caught by comparing keys), and the piece keeps a frozen deep
 *   copy, so editing the caller's object afterwards changes nothing;
 * - a statistic over no scored run is UNMEASURED, never 0: `stat()` never
 *   calls its function on an empty sample, and a result holding NaN,
 *   ±Infinity or `undefined` is unmeasured too;
 * - a run with no usable value (NaN, `undefined`, a cannot-tell projection) is
 *   a DROPPED run the engine counts, never a value.
 *
 * Pure: no I/O. The engine's run loop is elsewhere; this is what it and the
 * author test kit (`runReport`) hand to an aggregator.
 */

// ---------------------------------------------------------------- cannot tell

/** A frozen "cannot tell" tag; reached by authors only through a context. */
export const cannotTell = (why: string): CannotTell =>
  Object.freeze({ "~cannotTell": true as const, why });

/** Whether a value is the "cannot tell" tag. */
export const isCannotTell = (x: unknown): x is CannotTell =>
  typeof x === "object" &&
  x !== null &&
  (x as Readonly<Record<string, unknown>>)["~cannotTell"] === true;

/** A value as a message shows it. */
export const shown = (v: unknown): string => {
  if (typeof v === "string") return JSON.stringify(v);
  if (v === null) return "null";
  if (typeof v === "object") return "an object";
  return String(v);
};

// ---------------------------------------------------------------- piece meta

const isPlain = (x: unknown): x is Readonly<Record<string, unknown>> =>
  typeof x === "object" &&
  x !== null &&
  (Object.getPrototypeOf(x) === Object.prototype ||
    Object.getPrototypeOf(x) === null);

/**
 * A frozen deep COPY of plain data, made every time (an already-frozen object
 * too: `Object.freeze` is shallow). Anything else is returned as it is.
 */
export const frozenCopy = (x: unknown): unknown => {
  if (Array.isArray(x)) return Object.freeze(x.map(frozenCopy));
  if (!isPlain(x)) return x;
  return Object.freeze(
    Object.fromEntries(Object.entries(x).map(([k, v]) => [k, frozenCopy(v)])),
  );
};

type Issue = {
  readonly message: string;
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[];
};

const isSchema = (x: unknown): x is KeySchema =>
  (typeof x === "object" || typeof x === "function") &&
  x !== null &&
  typeof (x as Partial<KeySchema>)["~standard"]?.validate === "function";

const segment = (k: PropertyKey | { readonly key: PropertyKey }): string =>
  JSON.stringify(String(typeof k === "object" ? k.key : k));

const pathOf = (p: Issue["path"]): string =>
  p && p.length > 0 ? ` at [${p.map(segment).join("][")}]` : "";

/** The first key of `input` that `output` lacks, at any depth. */
function droppedKey(
  input: unknown,
  output: unknown,
  path: string,
): string | undefined {
  if (!isPlainOrArray(input) || !isPlainOrArray(output)) return undefined;
  for (const [k, v] of Object.entries(input)) {
    const at = `${path}[${JSON.stringify(k)}]`;
    if (!Object.hasOwn(output, k)) return at;
    const deeper = droppedKey(v, (output as Record<string, unknown>)[k], at);
    if (deeper !== undefined) return deeper;
  }
  return undefined;
}
const isPlainOrArray = (x: unknown): x is object =>
  typeof x === "object" && x !== null;

const isThenable = (x: unknown): boolean =>
  (typeof x === "object" || typeof x === "function") &&
  x !== null &&
  typeof (x as { then?: unknown }).then === "function";

/** Parse one piece's key with its own schema; refuse an issue, an async answer, a dropped key. */
function parseKey(id: string, schema: KeySchema, key: unknown): unknown {
  const r = schema["~standard"].validate(key);
  if (isThenable(r))
    throw new TypeError(
      `${id}: meta.schema validated asynchronously; a piece is parsed when it is built, so its schema must answer at once`,
    );
  const result = r as { readonly value?: unknown; readonly issues?: Issue[] };
  if (result.issues && result.issues.length > 0)
    throw new TypeError(
      `${id}: ${result.issues.map((x) => `${x.message}${pathOf(x.path)}`).join("; ")}`,
    );
  const dropped = droppedKey(key, result.value, "options");
  if (dropped !== undefined)
    throw new TypeError(
      `${id}: ${dropped} is not an option of this piece (its schema does not know it): a typo, or a validator that renames keys, which a piece's schema must not do`,
    );
  return frozenCopy(result.value);
}

type LooseMeta = {
  readonly id?: unknown;
  readonly key?: unknown;
  readonly schema?: unknown;
  readonly requires?: unknown;
};

function checkPair(id: string, m: LooseMeta): boolean {
  const hasKey = m.key !== undefined && m.key !== null;
  const hasSchema = m.schema !== undefined;
  if (hasKey && !hasSchema)
    throw new TypeError(
      `${id}: meta.key is set and meta.schema is not: nothing would parse these options. Give the piece a schema (a Standard Schema v1 validator; a key that only folds the keys of pieces already built names one that accepts anything)`,
    );
  if (!hasKey && hasSchema)
    throw new TypeError(
      `${id}: meta.schema is set and meta.key is not: there is nothing to parse (a typo for key?)`,
    );
  return hasKey;
}

function keyOf(id: string, m: LooseMeta): unknown {
  if (!isSchema(m.schema))
    throw new TypeError(
      `${id}: meta.schema must be a Standard Schema v1 validator (Effect: Schema.toStandardSchemaV1(schema)), got ${shown(m.schema)}`,
    );
  return parseKey(id, m.schema, m.key);
}

/** The meta the engine keeps, frozen: with options, their parsed frozen copy. */
export function parsedMeta(meta: PieceMeta): PieceMeta {
  const m = meta as LooseMeta;
  const id = typeof m.id === "string" ? m.id : "a piece";
  const hasKey = checkPair(id, m);
  const requires =
    m.requires === undefined ? {} : { requires: frozenCopy(m.requires) };
  const key = hasKey ? { key: keyOf(id, m) } : {};
  return Object.freeze({ ...meta, ...requires, ...key }) as PieceMeta;
}

/** A NEW function around `fn` with the parsed meta: `fn` itself is never written to. */
const piece = <F extends (...args: never[]) => unknown>(
  meta: PieceMeta,
  fn: F,
): F & { readonly meta: PieceMeta } =>
  Object.assign((...args: Parameters<F>) => fn(...args), {
    meta: parsedMeta(meta),
  }) as unknown as F & { readonly meta: PieceMeta };

/**
 * Attach data to a scorer; its options are parsed now.
 *
 * @public
 */
export function scorer<V, In = unknown, C = unknown>(
  meta: PieceMeta,
  fn: (run: In, ctx: ScoreContext<C>) => Scored<V> | Promise<Scored<V>>,
): Scorer<V, In, C> {
  return piece(meta, fn);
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
  return piece(meta, fn);
}

// ---------------------------------------------------------------- samples

/** The first place a value holds NaN, ±Infinity or `undefined`, or undefined. */
export function badLeaf(
  x: unknown,
  path: string,
  depth = 0,
): string | undefined {
  if (x === undefined) return `${path} is undefined`;
  if (typeof x === "number")
    return Number.isFinite(x) ? undefined : `${path} is ${x}`;
  if (!isPlainOrArray(x) || depth > 16 || STATS.has(x)) return undefined;
  return firstFound(Object.entries(x), ([k, v]) =>
    badLeaf(v, Array.isArray(x) ? `${path}[${k}]` : `${path}.${k}`, depth + 1),
  );
}

function firstFound<T>(
  xs: readonly T[],
  f: (x: T) => string | undefined,
): string | undefined {
  for (const x of xs) {
    const found = f(x);
    if (found !== undefined) return found;
  }
  return undefined;
}

type AnySample = Sample<unknown, unknown>;
type AnyDropped = Dropped<unknown>;

/** Engine-built collections only: a copy is not in this set. */
const COLLECTIONS = new WeakSet<object>();

/** Whether `x` is a collection the engine built. */
export const isEngineSamples = (x: unknown): boolean =>
  isPlainOrArray(x) && COLLECTIONS.has(x);

const lostAs = (
  x: AnySample,
  reason: AnyDropped["reason"],
  why: string,
): AnyDropped => ({
  case: x.case,
  index: x.index,
  trial: x.trial,
  reason,
  why,
});

function split(scored: readonly AnySample[]): {
  readonly usable: AnySample[];
  readonly lost: AnyDropped[];
} {
  const usable: AnySample[] = [];
  const lost: AnyDropped[] = [];
  for (const x of scored) {
    const bad = badLeaf(x.value, "the score");
    if (bad === undefined) usable.push(x);
    else lost.push(lostAs(x, "errored", `${bad}: not evidence`));
  }
  return { usable, lost };
}

function mapped(
  usable: readonly AnySample[],
  f: (v: unknown, x: AnySample) => unknown,
): { readonly out: AnySample[]; readonly more: AnyDropped[] } {
  const out: AnySample[] = [];
  const more: AnyDropped[] = [];
  for (const x of usable) {
    const v = f(x.value, x);
    if (isCannotTell(v)) more.push(lostAs(x, "cannot-tell", v.why));
    else out.push({ ...x, value: v });
  }
  return { out, more };
}

function byCase(
  usable: readonly AnySample[],
  lost: readonly AnyDropped[],
): CaseSamples<unknown, unknown>[] {
  const idx = [
    ...new Set([...usable.map((x) => x.index), ...lost.map((x) => x.index)]),
  ].sort((a, b) => a - b);
  return idx.map((i) => {
    const xs = usable.filter((x) => x.index === i);
    const ds = lost.filter((x) => x.index === i);
    return {
      case: (xs[0] ?? ds[0])?.case,
      index: i,
      samples: engineSamples(xs, ds),
    };
  });
}

/**
 * The engine's Samples over scored and dropped runs. A sample whose value is
 * unusable (NaN, ±Infinity or `undefined` anywhere) becomes an errored run.
 */
export function engineSamples<C, V>(
  scored: readonly Sample<C, V>[],
  dropped: readonly Dropped<C>[],
): Samples<C, V> {
  const parts = split(scored as readonly AnySample[]);
  const usable = parts.usable;
  const lost = [...(dropped as readonly AnyDropped[]), ...parts.lost];
  const self = Object.freeze({
    scored: Object.freeze(usable),
    dropped: Object.freeze(lost),
    where: (keep: (c: unknown) => boolean) =>
      engineSamples(
        usable.filter((x) => keep(x.case)),
        lost.filter((x) => keep(x.case)),
      ),
    filter: (
      keep: (x: AnySample) => boolean,
      why = "removed by samples.filter",
    ) =>
      engineSamples(usable.filter(keep), [
        ...lost,
        ...usable
          .filter((x) => !keep(x))
          .map((x) => lostAs(x, "excluded", why)),
      ]),
    map: (f: (v: unknown, x: AnySample) => unknown) => {
      const { out, more } = mapped(usable, f);
      return engineSamples(out, [...lost, ...more]);
    },
    byCase: () => byCase(usable, lost),
  });
  COLLECTIONS.add(self);
  return self as unknown as Samples<C, V>;
}

// ---------------------------------------------------------------- the statistic

type Counts = Omit<Coverage, "strata">;
type Inner = {
  readonly of: string;
  readonly coverage: Coverage;
  readonly state: "measured" | "partial" | "unmeasured";
  readonly value?: unknown;
  readonly why?: string;
};

/** A Stat's state lives here, not on the object: a spread or JSON copies none of it. */
const STATS = new WeakMap<object, Inner>();

const sentence = (of: string): string =>
  `${of} is a Stat: read it with stat.need(), or stat.need({ missing }) to accept a share of missing runs; a run with no evidence never reads as a number`;

const countsLine = (c: Counts): string =>
  `${c.planned - c.scored} of ${c.planned} planned runs (${c.errored} errored, ${c.cannotTell} cannot tell, ${c.excluded} excluded)`;

function checkShare(share: number): void {
  if (!(share >= 0 && share < 1))
    throw new RangeError(
      `stat.need({ missing }) takes a share 0 <= missing < 1, got ${share}`,
    );
}

function need(inner: Inner, tolerate?: { readonly missing: number }): unknown {
  const share = tolerate?.missing ?? 0;
  checkShare(share);
  if (inner.state === "unmeasured")
    throw new Error(`${inner.of} is unmeasured: ${inner.why ?? ""}`);
  const parts: [string, Counts][] = [
    ["", inner.coverage],
    ...Object.entries(inner.coverage.strata ?? {}),
  ];
  for (const [label, c] of parts) {
    const share_ = (c.planned - c.scored) / c.planned;
    if (share_ > share)
      throw new Error(
        `${inner.of} has no evidence for ${countsLine(c)}${label ? ` in stratum "${label}"` : ""}; stat.need({ missing: ${share_.toFixed(2)} }) accepts that share by name`,
      );
  }
  return inner.value;
}

function plainOf(inner: Inner): Readonly<Record<string, unknown>> {
  const base = { of: inner.of, state: inner.state, coverage: inner.coverage };
  switch (inner.state) {
    case "unmeasured":
      return { ...base, why: inner.why };
    case "partial":
      return { ...base, valueOverScored: inner.value };
    case "measured":
      return { ...base, value: inner.value };
  }
}

function makeStat(inner: Inner): object {
  const throwing = {
    get: () => {
      throw new TypeError(sentence(inner.of));
    },
    enumerable: false,
  };
  const s = Object.defineProperties(
    { of: inner.of, coverage: Object.freeze(inner.coverage) },
    {
      kind: throwing,
      value: throwing,
      toJSON: { value: () => plainOf(inner), enumerable: false },
      need: {
        value: (tolerate?: { readonly missing: number }) =>
          need(inner, tolerate),
        enumerable: false,
      },
    },
  );
  Object.freeze(s);
  STATS.set(s, inner);
  return s;
}

/** Whether `x` is a Stat built by `stat()`. */
export const isStat = (x: unknown): boolean =>
  isPlainOrArray(x) && STATS.has(x);

/** The path of a Stat inside a value, or undefined. */
function statInside(x: unknown, path: string, depth = 0): string | undefined {
  if (!isPlainOrArray(x) || depth > 16) return undefined;
  if (STATS.has(x)) return path;
  return firstFound(Object.entries(x), ([k, v]) =>
    statInside(
      v,
      Array.isArray(x) ? `${path}[${k}]` : `${path}.${k}`,
      depth + 1,
    ),
  );
}

const countOf = (
  scored: readonly AnySample[],
  dropped: readonly AnyDropped[],
): Counts => {
  const by = (r: AnyDropped["reason"]) =>
    dropped.filter((d) => d.reason === r).length;
  return {
    planned: scored.length + dropped.length,
    scored: scored.length,
    errored: by("errored"),
    cannotTell: by("cannot-tell"),
    excluded: by("excluded"),
  };
};

function coverageOf(
  scored: readonly AnySample[],
  dropped: readonly AnyDropped[],
  strata?: (c: unknown) => string,
): Coverage {
  const base = countOf(scored, dropped);
  if (strata === undefined) return base;
  const labels = [
    ...new Set([...scored, ...dropped].map((x) => strata(x.case))),
  ].sort();
  const per = (l: string) =>
    countOf(
      scored.filter((x) => strata(x.case) === l),
      dropped.filter((x) => strata(x.case) === l),
    );
  return {
    ...base,
    strata: Object.fromEntries(labels.map((l) => [l, per(l)])),
  };
}

function judgeValue(of: string, coverage: Coverage, v: unknown): Inner {
  const nested = statInside(v, "value");
  if (nested !== undefined)
    throw new TypeError(
      `${of}: ${nested} is a Stat; a statistic's value is data. Put the inner Stat beside it in the report (summary({ ... })), never inside`,
    );
  if (isCannotTell(v)) return { of, coverage, state: "unmeasured", why: v.why };
  const bad = badLeaf(v, "value");
  if (bad !== undefined)
    return {
      of,
      coverage,
      state: "unmeasured",
      why: `${bad}: the statistic has no value over these runs`,
    };
  const state = coverage.scored < coverage.planned ? "partial" : "measured";
  return { of, coverage, state, value: v };
}

function noneScored(
  coverage: Coverage,
  dropped: readonly AnyDropped[],
): string {
  const first = dropped[0];
  return `no planned run was scored (${coverage.errored} errored, ${coverage.cannotTell} cannot tell, ${coverage.excluded} excluded${first ? `: ${first.why}` : ""})`;
}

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
  fn: (
    scored: NonEmpty<Sample<C, V>>,
    from: Samples<C, V>,
    info: ReduceInput,
  ) => Scored<T>,
  strata?: (c: C) => string,
): Aggregator<V, Stat<T>, C> {
  const parsed = parsedMeta(meta);
  const of = parsed.id ?? "a statistic";
  const run = (samples: Samples<C, V>, info: ReduceInput): Stat<T> => {
    if (!isEngineSamples(samples))
      throw new TypeError(
        `${of} takes the engine's Samples, not ${Array.isArray(samples) ? "an array" : typeof samples}: narrow them with samples.where(keep) or samples.filter(keep, why), never a copy`,
      );
    const scored = samples.scored as readonly AnySample[];
    const dropped = samples.dropped as readonly AnyDropped[];
    const coverage = coverageOf(
      scored,
      dropped,
      strata as ((c: unknown) => string) | undefined,
    );
    if (scored.length === 0)
      return makeStat({
        of,
        coverage,
        state: "unmeasured",
        why: noneScored(coverage, dropped),
      }) as Stat<T>;
    const v = fn(samples.scored as NonEmpty<Sample<C, V>>, samples, info);
    return makeStat(judgeValue(of, coverage, v)) as Stat<T>;
  };
  return Object.assign(run, { meta: parsed });
}

// ====================================================================== eval-pieces.ts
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

// ---------------------------------------------------------------- helpers

/** A combinator's key only folds the keys of pieces already built: nothing is left to parse. */
export const Derived = Schema.toStandardSchemaV1(Schema.Unknown);

const metaOf = (x: object): PieceMeta =>
  (x as { readonly meta?: PieceMeta }).meta ?? {};

/** Fold the children's data into a combinator's own: ids and keys nest, capabilities union. */
export function fold(
  id: string,
  children: Readonly<Record<string, object>>,
  extra?: KeyData,
): PieceMeta {
  const metas = Object.entries(children).map(
    ([k, c]) => [k, metaOf(c)] as const,
  );
  const requires: Capability[] = [
    ...new Set(metas.flatMap(([, m]) => m.requires ?? [])),
  ];
  const of = Object.fromEntries(
    metas.map(([k, m]) => [k, { id: m.id ?? "fn", key: m.key ?? null }]),
  );
  return { id, key: { of, extra: extra ?? null }, requires, schema: Derived };
}

/**
 * A member slot: any function with `meta`. Its call signature is the loosest
 * there is, so a generic built-in keeps its default case type; the extractors
 * below do the typing.
 */
type Piece = { readonly meta?: PieceMeta } & ((...args: never) => unknown);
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

/**
 * Several aggregators under the user's names → one aggregator whose value is
 * the record. Project a record score by field inside it
 * (`over("solved", rate())`).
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
> {
  type Member = Aggregator<MembersValue<F>, unknown, MembersSampleCase<F>>;
  return aggregator(
    fold("testbud:summary", pieces),
    (samples: Samples<MembersSampleCase<F>, MembersValue<F>>, info) =>
      Object.fromEntries(
        Object.entries(pieces).map(([k, p]) => [
          k,
          (p as Member)(samples, info),
        ]),
      ) as { readonly [K in keyof F]: ReportOf<F[K]> },
  );
}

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
        ...ctx,
        case: f(ctx.case),
        cannotTell: ctx.cannotTell,
        judge: ctx.judge,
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

// ====================================================================== t-distribution.ts
/**
 * Student's t two-sided p-value, from the regularized incomplete beta. Pure
 * numerics shared by the app-layer A/B comparison (`src/stats.ts`) and the
 * eval kit's `welch` (`./eval-stats.ts`). The numerics (log-gamma, incomplete
 * beta) are specialized to the argument range these tests produce (a, b ≥
 * 0.5; x ∈ (0,1)); they are not a general library.
 */
// Lanczos coefficients (g = 7) for log-gamma; sufficient for the beta args here.
const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];

/** Log-gamma via Lanczos. Valid for x ≥ 0.5 (all args used below satisfy this). */
function lgamma(x: number): number {
  const g = 7;
  const xm1 = x - 1;
  const base = LANCZOS.reduce(
    (acc, c, i) => acc + c / (xm1 + i + 1),
    0.99999999999980993,
  );
  const tt = xm1 + g + 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (xm1 + 0.5) * Math.log(tt) -
    tt +
    Math.log(base)
  );
}

/** Continued fraction for the incomplete beta (Numerical Recipes betacf). */
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 1e-12;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 / (1 - (qab * x) / qap);
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 / (1 + aa * d);
    c = 1 + aa / c;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 / (1 + aa * d);
    c = 1 + aa / c;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b) ∈ [0, 1]. */
export function regularizedIncompleteBeta(
  a: number,
  b: number,
  x: number,
): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    lgamma(a + b) -
      lgamma(a) -
      lgamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (front * betacf(a, b, x)) / a
    : 1 - (front * betacf(b, a, 1 - x)) / b;
}

/** Two-sided p-value for Student's t with `df` degrees of freedom. */
export function tPValueTwoSided(t: number, df: number): number {
  if (df <= 0) return 1;
  return regularizedIncompleteBeta(df / 2, 0.5, df / (df + t * t));
}

// ====================================================================== eval-stats.ts
/**
 * The two tests a statistic needs, with their inputs PARSED: `wilson` (a
 * rate's interval) and `welch` (two means). Public on `testbud/eval/score`,
 * so a user's statistic has exactly what a built-in has.
 *
 * WHY THEY REFUSE INSTEAD OF RETURNING: a Wilson interval over n = 0 used to
 * be [0, 1], an interval over no evidence, and a Welch test over one value per
 * side had se = 0, an infinite t and a "significant" verdict. Both are a
 * number invented from missing evidence, so both are a `RangeError`; the
 * caller (a `stat()`) turns "not enough runs" into "cannot tell" before it
 * calls them.
 *
 * Pure.
 */

const isCount = (x: number): boolean => Number.isInteger(x) && x >= 0;

/**
 * The Wilson score interval for `k` successes in `n ≥ 1` runs at confidence
 * 1 − alpha. Refuses n = 0, k outside 0..n, a fraction and an alpha outside
 * (0, 1).
 *
 * @param k - successes, a whole number 0 ≤ k ≤ n
 * @param n - runs, a whole number ≥ 1
 * @param alpha - 1 − confidence, in (0, 1); 0.05 by default
 *
 * @beta
 */
export function wilson(k: number, n: number, alpha = 0.05): Interval {
  if (!isCount(n) || n < 1 || !isCount(k) || k > n)
    throw new RangeError(
      `wilson(k, n) takes whole counts 0 <= k <= n with n >= 1, got k=${k}, n=${n}: a rate over no run has no interval`,
    );
  if (!(alpha > 0 && alpha < 1))
    throw new RangeError(
      `wilson(k, n, alpha) takes 0 < alpha < 1, got ${alpha}`,
    );
  return wilsonInterval(k, n, alpha);
}

const mean = (x: readonly number[]): number =>
  x.reduce((s, v) => s + v, 0) / x.length;
const variance = (x: readonly number[], m: number): number =>
  x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1);

function checkSide(x: readonly number[], other: readonly number[]): void {
  if (x.length < 2 || other.length < 2)
    throw new RangeError(
      `welch() needs at least 2 values on each side for a variance, got ${x.length} and ${other.length}`,
    );
  if (!x.every(Number.isFinite))
    throw new RangeError("welch() takes finite numbers only");
}

/**
 * Welch's unequal-variance t-test: the difference of the means (`a − b`) and
 * its two-sided p-value. Refuses fewer than 2 values on a side or a value that
 * is not finite.
 *
 * @param a - one side's values
 * @param b - the other side's values
 *
 * @beta
 */
export function welch(
  a: readonly number[],
  b: readonly number[],
): { readonly delta: number; readonly pValue: number } {
  checkSide(a, b);
  checkSide(b, a);
  const [ma, mb] = [mean(a), mean(b)];
  const [va, vb] = [variance(a, ma) / a.length, variance(b, mb) / b.length];
  const delta = ma - mb;
  if (va + vb === 0) return { delta, pValue: delta === 0 ? 1 : 0 };
  const df =
    (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
  return { delta, pValue: tPValueTwoSided(delta / Math.sqrt(va + vb), df) };
}

// ====================================================================== eval-statistics.ts
/**
 * Built-in STATISTICS, written only with the kit (`stat`, `aggregator`), so a
 * user's statistic has exactly what a built-in has.
 *
 * Missing evidence never becomes a number here:
 * - every built-in checks the TYPE of each value through the engine's `map`,
 *   so a `null` (a JavaScript scorer, a judge that failed soft) or a string is
 *   a cannot-tell run the engine counts, never 0 and never a miss;
 * - a statistic over no scored run is unmeasured (`stat()` never calls its
 *   function on an empty sample);
 * - `abDelta` gives a verdict only when the test found a signal: one run per
 *   arm (no variance) or overlapping intervals is "cannot tell", never
 *   "better", "worse" or a third label a gate could negate into a pass.
 *
 * Pure.
 */

const num = (v: number | boolean): number =>
  typeof v === "boolean" ? (v ? 1 : 0) : v;

/** A value of the type a statistic reads, or a cannot-tell naming what came instead. */
export const only =
  <V>(what: string, ok: (v: unknown) => v is V, info: ReduceInput) =>
  (v: unknown): Scored<V> =>
    ok(v)
      ? v
      : info.cannotTell(
          `the score is ${shown(v)}, not ${what}: a value of the wrong type is not evidence`,
        );
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
export const isNumOrBool = (v: unknown): v is number | boolean =>
  typeof v === "number" || typeof v === "boolean";

/** A statistic over values of one type: the type check runs first, as an engine projection. */
export const typed = <V, R, C>(
  ok: (v: unknown) => v is V,
  what: string,
  inner: Aggregator<V, R, C>,
): Aggregator<V, R, C> =>
  aggregator<V, R, C>(inner.meta ?? {}, (s, info) =>
    // anything but the engine's own collection goes to `inner` untouched, so stat() refuses it by name
    inner(
      Array.isArray(s) || !Object.isFrozen(s) || typeof s.map !== "function"
        ? s
        : s.map(only(what, ok, info)),
      info,
    ),
  );

// ---------------------------------------------------------------- rate

/**
 * A fraction with its Wilson interval.
 *
 * @public
 */
export interface RateValue {
  readonly rate: number;
  readonly k: number;
  readonly n: number;
  readonly interval: Interval;
}
/**
 * The share of boolean scores that are true, with its Wilson interval; over no scored run it is unmeasured.
 *
 * @beta
 */
export const rate = <C = unknown>(): Aggregator<boolean, Stat<RateValue>, C> =>
  typed<boolean, Stat<RateValue>, C>(
    isBool,
    "a boolean",
    stat<boolean, RateValue, C>({ id: "testbud:rate" }, (s) => {
      const k = s.filter((x) => x.value).length;
      return {
        rate: k / s.length,
        k,
        n: s.length,
        interval: wilson(k, s.length),
      };
    }),
  );

// ---------------------------------------------------------------- summary of one arm

/**
 * Mean, spread and counts of one set of numeric or boolean scores. `std` and
 * `se` are ABSENT over one run (a spread needs two values), never 0;
 * `successes` exists only when every score is boolean.
 *
 * @public
 */
export interface MetricValue {
  readonly mean: number;
  readonly std?: number;
  readonly se?: number;
  readonly n: number;
  readonly successes?: number;
  readonly passK: number;
}
/** The metric of a non-empty set of scores. */
export const metric = <C, V extends number | boolean>(
  s: NonEmpty<Sample<C, V>>,
): MetricValue => {
  const xs = s.map((x) => num(x.value));
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const std = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const binary = s.every((x) => typeof x.value === "boolean");
  return {
    mean,
    ...(n > 1 ? { std, se: std / Math.sqrt(n) } : {}),
    n,
    passK: xs.every((x) => x > 0) ? 1 : 0,
    ...(binary ? { successes: xs.filter((x) => x === 1).length } : {}),
  };
};

// ---------------------------------------------------------------- usage

/**
 * A mean over the runs that reported the quantity.
 *
 * @public
 */
export interface MeanValue {
  readonly mean: number;
  readonly n: number;
}
/**
 * The run means as STATISTICS over the scored runs, one per quantity: a run
 * whose harness reported no cost is a cannot-tell run of `cost` only.
 *
 * @public
 */
export interface UsageValue {
  readonly cost: Stat<MeanValue>;
  readonly duration: Stat<MeanValue>;
}
const meanOf = <C>(id: string) =>
  stat<number, MeanValue, C>({ id }, (s) => ({
    mean: s.reduce((a, x) => a + x.value, 0) / s.length,
    n: s.length,
  }));
/**
 * Mean cost and mean duration over the scored runs; totals over every run are the engine's bill.
 *
 * @beta
 */
export const usage = <C = unknown>(): Aggregator<unknown, UsageValue, C> =>
  aggregator<unknown, UsageValue, C>({ id: "testbud:usage" }, (s, info) => ({
    cost: meanOf<C>("testbud:usage.cost")(
      s.map((_v, x) =>
        x.usage.costUsd.state === "reported"
          ? x.usage.costUsd.value
          : info.cannotTell(x.usage.costUsd.why),
      ),
      info,
    ),
    duration: meanOf<C>("testbud:usage.duration")(
      s.map((_v, x) => x.usage.durationMs),
      info,
    ),
  }));

// ---------------------------------------------------------------- abDelta

/**
 * Which way is an improvement. Required: a cost that falls is "better" only because the eval says so.
 *
 * @public
 */
export type Better = "higher" | "lower";
/**
 * Where `treatment` stands against `baseline`, when the test found a signal.
 *
 * @public
 */
export interface AbDeltaValue {
  readonly baseline: MetricValue;
  readonly treatment: MetricValue;
  readonly delta: number;
  readonly better: Better;
  readonly verdict: "better" | "worse";
}
type ParsedAb<A extends string> = {
  readonly baseline: A;
  readonly treatment: A;
  readonly better: Better;
  readonly alpha: number;
};

const twoArms = Schema.makeFilter(
  (o: { readonly baseline: string; readonly treatment: string }) =>
    o.baseline === o.treatment
      ? `baseline and treatment are both "${o.baseline}": an A/B compares two arms`
      : undefined,
);
const Alpha = Schema.Finite.check(
  Schema.isGreaterThan(0),
  Schema.isLessThan(1),
);
const AbDeltaKey = Schema.toStandardSchemaV1(
  Schema.Struct({
    baseline: Schema.String,
    treatment: Schema.String,
    better: Schema.Literals(["higher", "lower"]),
    alpha: Schema.optionalKey(Alpha).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(0.05)),
    ),
  }).check(twoArms),
);

const disjoint = (x: Interval, y: Interval): boolean =>
  x.lo > y.hi || y.lo > x.hi;

type Arms<C> = {
  readonly b: readonly Sample<C, number | boolean>[];
  readonly t: readonly Sample<C, number | boolean>[];
  readonly bm: MetricValue;
  readonly tm: MetricValue;
};

/** Whether the arms differ beyond noise, and if not, why. */
function signal<C, A extends string>(
  o: ParsedAb<A>,
  { b, t, bm, tm }: Arms<C>,
): { readonly signal: boolean; readonly how: string } {
  if (bm.successes !== undefined && tm.successes !== undefined)
    return {
      signal: disjoint(
        wilson(tm.successes, tm.n, o.alpha),
        wilson(bm.successes, bm.n, o.alpha),
      ),
      how: `the Wilson intervals at alpha ${o.alpha} overlap (${o.baseline} ${bm.successes}/${bm.n}, ${o.treatment} ${tm.successes}/${tm.n})`,
    };
  const p = welch(
    t.map((x) => num(x.value)),
    b.map((x) => num(x.value)),
  ).pValue;
  return {
    signal: p < o.alpha,
    how: `Welch p = ${p.toFixed(3)} is not below alpha ${o.alpha} (n ${b.length} and ${t.length})`,
  };
}

function compare<C, A extends string>(
  o: ParsedAb<A>,
  arm: (c: C) => A,
  s: NonEmpty<Sample<C, number | boolean>>,
  info: ReduceInput,
): Scored<AbDeltaValue> {
  const b = s.filter((x) => arm(x.case) === o.baseline);
  const t = s.filter((x) => arm(x.case) === o.treatment);
  const [b0, ...bs] = b;
  const [t0, ...ts] = t;
  if (b0 === undefined || t0 === undefined)
    return info.cannotTell(
      `${b0 === undefined ? o.baseline : o.treatment}: no scored run in this arm`,
    );
  const arms = { b, t, bm: metric([b0, ...bs]), tm: metric([t0, ...ts]) };
  const binary =
    arms.bm.successes !== undefined && arms.tm.successes !== undefined;
  if (!binary && (b.length < 2 || t.length < 2))
    return info.cannotTell(
      `${b.length < 2 ? o.baseline : o.treatment}: Welch needs at least 2 scored runs per arm for a variance, got ${Math.min(b.length, t.length)}`,
    );
  return verdictOf(o, arms, info);
}

function verdictOf<C, A extends string>(
  o: ParsedAb<A>,
  arms: Arms<C>,
  info: ReduceInput,
): Scored<AbDeltaValue> {
  const test = signal(o, arms);
  if (!test.signal)
    return info.cannotTell(
      `no signal: ${test.how}; a difference the test cannot tell from noise is not a verdict, so raise trials`,
    );
  const delta = arms.tm.mean - arms.bm.mean;
  const improved = o.better === "higher" ? delta > 0 : delta < 0;
  return {
    baseline: arms.bm,
    treatment: arms.tm,
    delta,
    better: o.better,
    verdict: improved ? "better" : "worse",
  };
}

/**
 * Where `treatment` stands against `baseline` on one metric. Its options are
 * parsed when it is built (an arm against itself, an alpha outside (0, 1), an
 * option it does not know: a `TypeError`). The coverage is counted PER ARM.
 * The test follows the score's type: Wilson-disjoint at `alpha` for booleans,
 * Welch p < alpha otherwise (at least 2 runs per arm). No signal is "cannot
 * tell", never a verdict.
 *
 * @param arm - the case's arm label
 * @param given - the two arms, which way is better, and the test's level
 *
 * @beta
 */
export const abDelta = <C, const A extends string>(
  arm: (c: C) => A,
  given: {
    readonly baseline: NoInfer<A>;
    readonly treatment: NoInfer<A>;
    readonly better: Better;
    readonly alpha?: number;
  },
): Aggregator<number | boolean, Stat<AbDeltaValue>, C> => {
  // `alpha: undefined` type-checks (exactOptionalPropertyTypes is off), so it means "not given".
  const { alpha: givenAlpha, ...rest } = given;
  const raw = givenAlpha === undefined ? rest : given;
  const self = aggregator<number | boolean, Stat<AbDeltaValue>, C>(
    {
      id: "testbud:abDelta",
      key: raw as unknown as KeyData,
      schema: AbDeltaKey,
    },
    // Only the two compared arms are its plan: a third arm's lost runs are not this delta's missing evidence.
    (s, info) =>
      delta(
        s
          .where((c) => arm(c) === o.baseline || arm(c) === o.treatment)
          .map(only("a number or a boolean", isNumOrBool, info)),
        info,
      ),
  );
  const o = self.meta?.key as unknown as ParsedAb<A>;
  const delta = stat<number | boolean, AbDeltaValue, C>(
    { id: "testbud:abDelta", key: o as unknown as KeyData, schema: AbDeltaKey },
    (s, _from, info) => compare(o, arm, s, info),
    arm,
  );
  return self;
};

// ====================================================================== additions

/**
 * ADDITION (the engine's, no home yet): the harness-neutral request for ONE
 * agent run, what a `task` returns.
 *
 * @public
 */
export interface RunRequest {
  readonly prompt: string;
  /** A plugin dir installed for the run. */
  readonly plugin?: string;
  readonly skillsDir?: string;
  /** The project the agent starts in: a dir, or literal files. */
  readonly project?:
    | string
    | { readonly files: Readonly<Record<string, string>> };
  /** Run on a sealed copy of a commit; the run then exposes `workspace`. */
  readonly workspace?: { readonly source: string; readonly ref?: string };
  /** Copied into the final tree after the agent stops, before scoring. */
  readonly hidden?: string;
  /** Harness settings for the run: JSON data. */
  readonly settings?: { readonly [k: string]: KeyData };
  readonly model?: string;
  readonly effort?: string | number;
  readonly tools?: readonly string[];
  readonly stubSkillBodies?: boolean;
  readonly timeoutMs?: number;
}

/**
 * ADDITION: the run a request produces; a workspace only when the request asked for one.
 *
 * @public
 */
export type RunOf<Q extends RunRequest> = Run &
  (Q extends { readonly workspace: object }
    ? { readonly workspace: TrialWorkspaceView }
    : unknown);

/**
 * ADDITION (the engine's, no home yet): everything an eval is but its gate,
 * what a battery returns and an author spreads into `defineEval`. `In` is the
 * run the score reads; it defaults to the run the request produces.
 *
 * @public
 */
export interface EvalParts<C, Q extends RunRequest, V, R, In = RunOf<Q>> {
  readonly cases: (io: InputReader) => readonly C[];
  readonly task: (c: C, io: InputReader) => Q;
  readonly score: Scorer<V, In, C>;
  readonly report: Aggregator<V, R, C>;
}
