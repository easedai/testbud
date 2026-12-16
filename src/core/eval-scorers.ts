/**
 * Built-in SCORERS, written only with the kit (`scorer`), so a user's scorer
 * has exactly what a built-in has. Each reads one fact of a finished run and
 * says "cannot tell" through its context when the run carries no evidence for
 * it, never a default value.
 *
 * Pure.
 */
import { scorer } from "./eval-kit.js";
import type { ObservedSkill, Run, Scorer } from "./eval-kit-types.js";

/**
 * Which skill fired first, or `null` when none did; "cannot tell" on an
 * adapter that does not observe skill firing (never "none fired").
 *
 * @beta
 */
export const whichSkill = <C = unknown>(): Scorer<
  ObservedSkill | null,
  Pick<Run, "skills">,
  C
> =>
  scorer<ObservedSkill | null, Pick<Run, "skills">, C>(
    { id: "testbud:whichSkill", requires: ["skillFiring"] },
    (run, ctx) =>
      run.skills.observable
        ? (run.skills.fired[0]?.id ?? null)
        : ctx.cannotTell(run.skills.why),
  );

/**
 * The run's cost in USD; "cannot tell" when the harness reported none (a
 * harness that reports no USD, a run the timeout killed), never 0.
 *
 * @beta
 */
export const cost = <C = unknown>(): Scorer<number, Pick<Run, "usage">, C> =>
  scorer<number, Pick<Run, "usage">, C>({ id: "testbud:cost" }, (run, ctx) =>
    run.usage.costUsd.state === "reported"
      ? run.usage.costUsd.value
      : ctx.cannotTell(run.usage.costUsd.why),
  );
