/**
 * RESOLVE: each planned request as the harness will run it, before any run.
 *
 * A request may leave its model, effort, tools and timeout to the eval and the
 * harness. They are filled here, once, in one order that no spread can change:
 *
 *   model   request.model ?? def.model ?? def.defaultModel ?? the harness's default
 *   effort  request.effort ?? def.effort
 *   tools   request.tools ?? the harness's default
 *   timeout request.timeoutMs ?? the harness's default
 *
 * `defaultModel` is a battery's preference (`triggerRate` sets one), so an
 * author's own `model` wins wherever it is written. On a harness that picks its
 * own model there is nothing to fill, and a model the eval names is refused:
 * it would change nothing. The lock hashes the requests AS RESOLVED, so it
 * records the model a run actually used.
 *
 * Pure.
 */
import type { RunDefaults } from "../live-driver.js";
import type { RunRequest } from "./run.js";

/** The definition's values a request falls back to. */
export interface DefFallbacks {
  readonly model?: string;
  readonly defaultModel?: string;
  readonly effort?: string | number;
}

/** The harness a request resolves on: its name, and what it fills a request with. */
export interface ResolveTarget {
  readonly harness: string;
  readonly defaults: RunDefaults;
}

/** A request with what the eval and the harness fill in. */
export type ResolvedRequest = RunRequest & {
  readonly tools: readonly string[];
  readonly timeoutMs: number;
};

/** The model the eval itself names, before any request: its own, else its battery's. */
export function evalModel(
  def: DefFallbacks,
  defaults: RunDefaults,
): string | undefined {
  switch (defaults.model.kind) {
    case "harness-picks":
      return undefined;
    case "passed":
      return def.model ?? def.defaultModel ?? defaults.model.model;
  }
}

/** Why a model named on `request` or `def` cannot apply on `on`, or undefined. */
function modelRefusal(
  named: string | undefined,
  on: ResolveTarget,
): string | undefined {
  const { model } = on.defaults;
  if (model.kind !== "harness-picks" || named === undefined) return undefined;
  return `model ${JSON.stringify(named)}: the ${on.harness} harness picks its own model (${model.why}), so naming one would change nothing: remove it`;
}

/** `request` as it will run on `on`, or why it cannot. */
export function resolveRequest(
  request: RunRequest,
  def: DefFallbacks,
  on: ResolveTarget,
): ResolvedRequest | { readonly why: string } {
  const { defaults } = on;
  const why = modelRefusal(request.model ?? def.model, on);
  if (why !== undefined) return { why };
  const model = request.model ?? evalModel(def, defaults);
  const effort = request.effort ?? def.effort;
  return {
    ...request,
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort }),
    tools: request.tools ?? defaults.tools,
    timeoutMs: request.timeoutMs ?? defaults.timeoutMs,
  };
}
