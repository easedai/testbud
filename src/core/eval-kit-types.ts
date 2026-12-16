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
import type { BILL } from "./eval-kit.js";
import type { EngineSamples } from "./eval-samples.js";
import type { Stat } from "./eval-stat.js";
import type { Interval } from "./evidence.js";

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
 * The engine's bill, branded with a symbol only the kernel holds.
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
  | Readonly<RegExp>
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
   * The plugin's skills, each spelled as it FIRES on the eval's harness, read
   * through its adapter: `<plugin>:<skill>` on Claude Code, the skill's
   * directory name on Codex. A battery that spelled the id itself would
   * hard-code one harness, and on the other a skill that exists would never
   * match, so every run would read "did not fire".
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
/**
 * The planned runs of one aggregate, owned by the engine (`eval-samples.ts`).
 * Every way to narrow it returns another, so a statistic never sees a run set
 * the engine did not count. A spread copy is not one.
 */
export type { EngineSamples };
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
/**
 * What a gate meets when it reaches for a Stat's value directly.
 *
 * @public
 */
export interface ReadAStatInAClaim {
  readonly "gate a Stat with a claim, atLeast(stat, v => v.rate, 0.8): the engine judges it, and a run with no evidence never reads as a number": never;
}
/**
 * A statistic, built only by `stat()` (`eval-stat.ts`): it always carries its
 * coverage and is never computed over zero samples.
 */
export type { Stat };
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

/**
 * The harness-neutral request for ONE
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
 * The run a request produces; a workspace only when the request asked for one.
 *
 * @public
 */
export type RunOf<Q extends RunRequest> = Run &
  (Q extends { readonly workspace: object }
    ? { readonly workspace: TrialWorkspaceView }
    : unknown);

/**
 * Everything an eval is but its gate,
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
