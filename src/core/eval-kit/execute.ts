/**
 * SCORE: every planned (case, trial) runs once and is scored while its run is
 * still live (its sandbox, its tree), through the RUN PORT the runner wires.
 *
 * Every planned run ends in exactly one outcome. A run that threw, a scorer
 * that threw and a run the budget stopped are `errored`, with the reason; a
 * scorer that answered "cannot tell" is `cannot-tell`. None of them is a
 * value, and each keeps its usage, so the bill counts what it spent.
 */
import { runEffect } from "../effect-run.js";
import * as R from "remeda";
import type { RunUsage } from "../eval-driver.js";
import { unreported } from "../reported.js";
import { cannotTell, isCannotTell } from "./cannot-tell.js";
import type { EvalDef } from "./def.js";
import type { Plan } from "./plan.js";
import type { Run, RunRequest } from "./run.js";

/** What one run may spend: the budget the eval has not yet charged. */
export interface RunLimits {
  /** The run's own cost cap; the harness ends a turn that would cross it. */
  readonly maxBudgetUsd?: number;
}

/** Runs a request and hands the finished run to `use` while it is still live. */
export interface RunPort {
  /** The harness name, for what it did not report. */
  readonly harness: string;
  /**
   * Ready the place every run goes (its sandbox, its login) once, before the
   * first run, given how many the plan holds. A rejection refuses the eval
   * before anything spends. Absent: there is nothing to ready.
   */
  begin?(runs: number): Promise<void>;
  run<T>(
    request: RunRequest,
    use: (run: Run) => Promise<T>,
    limits?: RunLimits,
  ): Promise<T>;
}

interface Slot {
  readonly index: number;
  readonly trial: number;
}

interface Base extends Slot {
  readonly usage: RunUsage;
  /** The agent's own strings of this run (the report's provenance rule). */
  readonly agent: readonly string[];
}

/** How one planned run ended. */
export type Outcome =
  | (Base & { readonly kind: "scored"; readonly value: unknown })
  | (Base & { readonly kind: "errored" | "cannot-tell"; readonly why: string });

const message = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/**
 * A run the harness said errored, thrown by a run port: lost, never scored,
 * and still billed what the harness reported it spent.
 */
export class LostRun extends Error {
  constructor(
    why: string,
    readonly usage: RunUsage,
  ) {
    super(why);
    this.name = "LostRun";
  }
}

/** What a run the engine could not see spent: its own clock, nothing reported. */
function silentUsage(harness: string, durationMs: number): RunUsage {
  const why = "the run ended before the harness reported";
  return {
    costUsd: unreported(harness, why),
    tokens: unreported(harness, why),
    cacheTokens: unreported(harness, why),
    durationMs,
  };
}

const agentOf = (run: Run): readonly string[] => [
  run.output,
  ...(run.replies.observable ? run.replies.items : []),
];

async function scoreRun<C, V, R>(
  def: EvalDef<C, V, R>,
  run: Run,
  at: Slot & { readonly c: C },
): Promise<Outcome> {
  const base = {
    index: at.index,
    trial: at.trial,
    usage: run.usage,
    agent: agentOf(run),
  };
  try {
    const v: unknown = await def.score(run, {
      case: at.c,
      trial: at.trial,
      cannotTell,
    });
    return isCannotTell(v)
      ? { ...base, kind: "cannot-tell", why: v.why }
      : { ...base, kind: "scored", value: v };
  } catch (e) {
    return { ...base, kind: "errored", why: `the scorer threw: ${message(e)}` };
  }
}

interface Env {
  readonly port: RunPort;
  /** The reported cost so far, keyed by this object. */
  readonly ledger: object;
}

const SPENT = new WeakMap<object, number>();

/** The next run's own cap: the budget not yet charged, as `runEval` gives it. */
function limitsOf(max: number | undefined, ledger: object): RunLimits {
  return max === undefined
    ? {}
    : { maxBudgetUsd: max - (SPENT.get(ledger) ?? 0) };
}

/** Why the budget stops the next run, or undefined. */
function budgetWhy(
  max: number | undefined,
  ledger: object,
): string | undefined {
  const total = SPENT.get(ledger) ?? 0;
  if (max === undefined || total < max) return undefined;
  return `not run: the reported cost reached maxCostUsd ${String(max)} (${total.toFixed(4)})`;
}

const charge = (ledger: object, o: Outcome): Outcome => {
  const cost = o.usage.costUsd.state === "reported" ? o.usage.costUsd.value : 0;
  SPENT.set(ledger, (SPENT.get(ledger) ?? 0) + cost);
  return o;
};

const errored = (at: Slot, why: string, usage: RunUsage): Outcome => ({
  index: at.index,
  trial: at.trial,
  kind: "errored",
  why,
  usage,
  agent: [],
});

interface Planned<C> extends Slot {
  readonly c: C;
  readonly request: RunRequest;
}

/** Run `at` under the budget not yet charged, and score it while it is live. */
const scoredRun = <C, V, R>(
  def: EvalDef<C, V, R>,
  env: Env,
  at: Planned<C>,
): Promise<Outcome> =>
  env.port.run(
    at.request,
    (run) => scoreRun(def, run, at),
    limitsOf(def.maxCostUsd, env.ledger),
  );

async function runOne<C, V, R>(
  def: EvalDef<C, V, R>,
  env: Env,
  at: Planned<C>,
): Promise<Outcome> {
  const stop = budgetWhy(def.maxCostUsd, env.ledger);
  if (stop !== undefined)
    return errored(at, stop, silentUsage(env.port.harness, 0));
  const started = performance.now();
  try {
    return charge(env.ledger, await scoredRun(def, env, at));
  } catch (e) {
    const ms = performance.now() - started;
    const usage =
      e instanceof LostRun ? e.usage : silentUsage(env.port.harness, ms);
    return charge(
      env.ledger,
      errored(at, `the run failed: ${message(e)}`, usage),
    );
  }
}

/** Every planned run of `plan`, scored, in plan order. */
export async function execute<C, V, R>(
  def: EvalDef<C, V, R>,
  port: RunPort,
  plan: Plan<C>,
): Promise<readonly Outcome[]> {
  const slots = R.zip(plan.cases, plan.requests).flatMap(
    ([c, request], index) =>
      Array.from({ length: plan.trials }, (_, trial) => ({
        index,
        trial,
        c,
        request,
      })),
  );
  const env = { port, ledger: {} };
  return runEffect(({ Effect }) =>
    Effect.forEach(slots, (at) => Effect.promise(() => runOne(def, env, at)), {
      concurrency: def.concurrency ?? 1,
    }),
  );
}
