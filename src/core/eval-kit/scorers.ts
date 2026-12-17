/**
 * Built-in SCORERS, written only with the kit (`scorer`), so a user's scorer
 * has exactly what a built-in has. Each reads one fact of a finished run and
 * says "cannot tell" through its context when the run carries no evidence for
 * it, never a default value.
 *
 * Pure.
 */
import { scorer, type Scorer } from "./def.js";
import type { Run } from "./run.js";

/**
 * Which skill fired first, as the harness names it, or `null` when none did;
 * "cannot tell" on an adapter that does not observe skill firing (never "none
 * fired").
 *
 * @public
 */
export const whichSkill = <C = unknown>(): Scorer<
  string | null,
  C,
  Pick<Run, "skills">
> =>
  scorer<string | null, C, Pick<Run, "skills">>(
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
 * @public
 */
export const cost = <C = unknown>(): Scorer<number, C, Pick<Run, "usage">> =>
  scorer<number, C, Pick<Run, "usage">>({ id: "testbud:cost" }, (run, ctx) =>
    run.usage.costUsd.state === "reported"
      ? run.usage.costUsd.value
      : ctx.cannotTell(run.usage.costUsd.why),
  );
