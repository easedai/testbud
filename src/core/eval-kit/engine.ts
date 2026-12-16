/**
 * THE ENGINE: plan → score → ledger → reduce → gate, for an eval declared in
 * the six-concept form (cases, trials, task, score, report, assert).
 *
 * Its one promise: missing evidence never becomes a number or a pass.
 * - The LEDGER is counted from the plan, per case, before `report` runs: a case
 *   whose lost runs exceed the declared `missing` share makes the eval
 *   incomplete, whatever the statistics say.
 * - `report` gets the engine's Samples (frozen, over a copy of the cases) and the
 *   bill (totals only); a number outside a Stat in what it returns, or one of the
 *   agent's own strings, fails the eval.
 * - The gate's claims are judged in three-valued logic; only TRUE passes.
 *
 * TODO(#1238): the plan hash (from the encoded cases) and the report encoder at
 * `--update` (NaN, ±Infinity, cycles, a custom `toJSON`, `valueOverScored`) hook
 * in after the plan and after the gate; both build on the lock's value encoder.
 */
import { billOf, type UsageSummary } from "./bill.js";
import { cannotTell } from "./cannot-tell.js";
import { parseDef, type EvalDef } from "./def.js";
import { execute, type Outcome, type RunPort } from "./execute.js";
import { judgeGate } from "./gate.js";
import { plan, type Plan } from "./plan.js";
import { agentTextPath, bareNumberPath } from "./report-rule.js";
import {
  badLeaf,
  makeSamples,
  type Dropped,
  type EngineSamples,
  type InputReader,
  type Sample,
} from "./samples.js";

export type { RunPort, Outcome } from "./execute.js";

/** How a six-concept eval ended. Every way is a variant: no caller reads "no report" as "passed". */
export type KitOutcome<R> =
  | { readonly kind: "skipped"; readonly why: string }
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "incomplete";
      readonly why: string;
      readonly bill: UsageSummary;
    }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly bill: UsageSummary;
      readonly report?: R;
    }
  | {
      readonly kind: "measured" | "passed";
      readonly bill: UsageSummary;
      readonly report: R;
    };

/** What the runner wires: how to run a request, and how to read declared inputs. */
export interface KitEnv {
  readonly port: RunPort;
  readonly io: InputReader;
}

const message = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

const lostRun = (o: Outcome): boolean =>
  o.kind !== "scored" ||
  (o.value === undefined ? true : badLeaf(o.value, "the score") !== undefined);

/** Why the per-case ledger says the evidence is short, or undefined. */
export function ledgerWhy(
  outcomes: readonly Outcome[],
  cases: number,
  missing: number,
): string | undefined {
  const short = Array.from({ length: cases }, (_, i) => {
    const runs = outcomes.filter((o) => o.index === i);
    return { i, n: runs.length, m: runs.filter(lostRun).length };
  }).filter((g) => g.n > 0 && g.m / g.n > missing);
  if (short.length === 0) return undefined;
  const named = short
    .slice(0, 3)
    .map((g) => `case ${String(g.i)} ${String(g.m)} of ${String(g.n)}`)
    .join(", ");
  const more = short.length > 3 ? ` and ${String(short.length - 3)} more` : "";
  return `no evidence beyond the declared share ${String(missing)}: ${named}${more}`;
}

type Scored = Extract<Outcome, { readonly kind: "scored" }>;
type Lost = Exclude<Outcome, { readonly kind: "scored" }>;

const isScored = (o: Outcome): o is Scored => o.kind === "scored";
const isLost = (o: Outcome): o is Lost => o.kind !== "scored";

function withCase<O extends Outcome, C>(
  os: readonly O[],
  p: Plan<C>,
): readonly (readonly [O, C])[] {
  return os.flatMap((o) => {
    const c = p.cases.at(o.index);
    return c === undefined ? [] : [[o, c] as const];
  });
}

function samplesOf<C, V>(
  outcomes: readonly Outcome[],
  p: Plan<C>,
  root: object,
): EngineSamples<C, V> {
  const scored = withCase(outcomes.filter(isScored), p).map(
    ([o, c]): Sample<C, V> => ({
      case: c,
      index: o.index,
      trial: o.trial,
      usage: o.usage,
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- def.score produced it, so it is the scorer's V; badLeaf in makeSamples checks it is evidence.
      value: o.value as V,
    }),
  );
  const dropped = withCase(outcomes.filter(isLost), p).map(
    ([o, c]): Dropped<C> => ({
      case: c,
      index: o.index,
      trial: o.trial,
      reason: o.kind,
      why: o.why,
    }),
  );
  return makeSamples(scored, dropped, root);
}

interface Reduced<C> {
  readonly p: Plan<C>;
  readonly outcomes: readonly Outcome[];
  readonly bill: UsageSummary;
  readonly io: InputReader;
  readonly root: object;
}

/** Why `report` breaks the report rule, or undefined. */
function ruleWhy(
  report: unknown,
  outcomes: readonly Outcome[],
): string | undefined {
  const bare = bareNumberPath(report, "report");
  if (bare !== undefined)
    return `report rule: ${bare} is a number outside a Stat: build it with stat(meta, fn), which reads "unmeasured" when no run left evidence`;
  const agent = agentTextPath(
    report,
    "report",
    new Set(outcomes.flatMap((o) => o.agent)),
  );
  return agent === undefined
    ? undefined
    : `report rule: ${agent} is the agent's own text: a gate over the agent's words is a gate the agent can write`;
}

/** Reduce: the report, or why it is refused. */
function reduce<C, V, R>(
  def: EvalDef<C, V, R>,
  run: Reduced<C>,
): { readonly report: R } | { readonly why: string } {
  try {
    const samples = samplesOf<C, V>(run.outcomes, run.p, run.root);
    const report = def.report(samples, {
      trials: run.p.trials,
      usage: run.bill,
      io: run.io,
      cannotTell,
    });
    const why = ruleWhy(report, run.outcomes);
    return why === undefined ? { report } : { why };
  } catch (e) {
    return { why: `report threw: ${message(e)}` };
  }
}

function gated<R>(
  gate: ((view: never) => unknown) | undefined,
  report: R,
  ctx: {
    readonly bill: UsageSummary;
    readonly root: object;
    readonly missing: number;
  },
): KitOutcome<R> {
  if (gate === undefined) return { kind: "measured", bill: ctx.bill, report };
  const v = judgeGate(gate, report, { root: ctx.root, missing: ctx.missing });
  return v.verdict === "pass"
    ? { kind: "passed", bill: ctx.bill, report }
    : { kind: "failed", why: `${v.truth}: ${v.why}`, bill: ctx.bill, report };
}

function parsed(def: unknown): string | undefined {
  try {
    parseDef(def);
    return undefined;
  } catch (e) {
    return message(e);
  }
}

/** Everything before the runs: the parse, the skip, the plan. */
function prepare<C, V, R>(
  def: EvalDef<C, V, R>,
  io: InputReader,
): { readonly plan: Plan<C> } | KitOutcome<R> {
  const refusal = parsed(def);
  if (refusal !== undefined) return { kind: "refused", why: refusal };
  const skip = def.skipIf?.();
  if (skip !== undefined) return { kind: "skipped", why: skip };
  const planned = plan(def, io);
  return "why" in planned
    ? { kind: "refused", why: `plan: ${planned.why}` }
    : planned;
}

/** Why the port could not ready the plan's runs, or undefined. */
async function started<C>(
  port: RunPort,
  p: Plan<C>,
): Promise<string | undefined> {
  try {
    await port.begin?.(p.cases.length * p.trials);
    return undefined;
  } catch (e) {
    return message(e);
  }
}

/** Run a six-concept eval end to end. `def` is parsed here if `defineEval` did not. */
export async function runKitEval<C, V, R>(
  def: EvalDef<C, V, R>,
  env: KitEnv,
): Promise<KitOutcome<R>> {
  const ready = prepare(def, env.io);
  if ("kind" in ready) return ready;
  const start = await started(env.port, ready.plan);
  if (start !== undefined) return { kind: "refused", why: start };
  const outcomes = await execute(def, env.port, ready.plan);
  const bill = billOf(outcomes.map((o) => o.usage));
  const missing = def.missing ?? 0;
  const short = ledgerWhy(outcomes, ready.plan.cases.length, missing);
  if (short !== undefined) return { kind: "incomplete", why: short, bill };
  return reduceAndGate(
    def,
    { p: ready.plan, outcomes, bill, io: env.io, root: {} },
    missing,
  );
}

function reduceAndGate<C, V, R>(
  def: EvalDef<C, V, R>,
  run: Reduced<C>,
  missing: number,
): KitOutcome<R> {
  const r = reduce(def, run);
  if ("why" in r) return { kind: "failed", why: r.why, bill: run.bill };
  return gated(def.assert, r.report, {
    bill: run.bill,
    root: run.root,
    missing,
  });
}
