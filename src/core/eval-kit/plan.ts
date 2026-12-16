/**
 * PLAN: the cases, and one decoded request per case, before any run starts.
 *
 * Everything that can be refused without spending is refused here: a task
 * result that is not a `RunRequest` (unknown keys included), a case the engine
 * cannot copy (it holds a function), and a `check.skill` id in the scorer's key
 * that no planned plugin loads (a check that can never match reads every run as
 * "did not fire").
 */
import * as Schema from "effect/Schema";
import type { EvalDef } from "./def.js";
import { RunRequestSchema, type RunRequest } from "./run.js";
import type { InputReader } from "./samples.js";

/** The runs an eval plans: its cases and one request each. */
export interface Plan<C> {
  readonly cases: readonly C[];
  readonly requests: readonly RunRequest[];
  readonly trials: number;
}

/** A plan, or why there is none. */
export type Planned<C> = { readonly plan: Plan<C> } | { readonly why: string };

const decodeRequest = Schema.decodeUnknownExit(RunRequestSchema, {
  onExcessProperty: "error",
});

const flat = (s: string): string => s.replace(/\s+/g, " ").slice(0, 200);

function requestOf<C>(
  task: (c: C) => unknown,
  c: C,
  i: number,
): RunRequest | string {
  const r = decodeRequest(task(c));
  return r._tag === "Success"
    ? r.value
    : `case ${String(i)}: the task's result is not a RunRequest: ${flat(String(r.cause))}`;
}

/** The scorer key's `check.skill` ids (`{ kind: "skill", id }`), at any depth. */
export function skillRefs(key: unknown): readonly string[] {
  if (typeof key !== "object" || key === null) return [];
  const own: readonly unknown[] =
    Reflect.get(key, "kind") === "skill" ? [Reflect.get(key, "id")] : [];
  const ids = own.filter((id): id is string => typeof id === "string");
  return [...ids, ...Object.values(key).flatMap(skillRefs)];
}

/** Why a skill id the scorer checks names no skill the planned runs load, or undefined. */
export function skillNotLoaded(
  key: unknown,
  requests: readonly RunRequest[],
  io: InputReader,
): string | undefined {
  const ids = skillRefs(key);
  if (ids.length === 0) return undefined;
  const plugins = [
    ...new Set(
      requests.flatMap((r) => (r.plugin === undefined ? [] : [r.plugin])),
    ),
  ];
  const loaded = plugins.flatMap((p) =>
    io.skillNames(p).map((n) => `${io.pluginName(p)}:${n}`),
  );
  const bad = ids.find((id) => !loaded.includes(id));
  return bad === undefined
    ? undefined
    : `the score checks check.skill("${bad}"), which names no skill the planned runs load (${loaded.join(", ") || "none"}): a check that can never match reads every run as "did not fire"`;
}

const copied = <C>(
  cases: readonly C[],
): { readonly cases: readonly C[] } | { readonly why: string } => {
  try {
    return { cases: structuredClone(cases) };
  } catch (e) {
    return {
      why: `a case is not data the engine can copy (${e instanceof Error ? e.message : String(e)}): a case holds strings, numbers, lists and records`,
    };
  }
};

function requestsOf<C>(
  cases: readonly C[],
  task: (c: C) => unknown,
): { readonly requests: readonly RunRequest[] } | { readonly why: string } {
  const decoded = cases.map((c, i) => requestOf(task, c, i));
  const bad = decoded.find((r): r is string => typeof r === "string");
  if (bad !== undefined) return { why: bad };
  return {
    requests: decoded.filter((r): r is RunRequest => typeof r !== "string"),
  };
}

/** Plan `def`: its cases (copied), their requests (decoded), every refusal before a run. */
export function plan<C, V, R>(
  def: EvalDef<C, V, R>,
  io: InputReader,
): Planned<C> {
  const copy = copied(def.cases(io));
  if ("why" in copy) return copy;
  const r = requestsOf(copy.cases, (c: C) => def.task(c, io));
  if ("why" in r) return r;
  const skill = skillNotLoaded(def.score.meta?.key, r.requests, io);
  if (skill !== undefined) return { why: skill };
  return {
    plan: { cases: copy.cases, requests: r.requests, trials: def.trials },
  };
}
