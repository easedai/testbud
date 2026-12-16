/**
 * The one place a `ModelOutputParser`'s result is normalised.
 *
 * WHY: the port accepts two spellings of a run's turn count and spend (see
 * `ParsedModelRun`): the plain numbers an adapter written before `Reported`
 * returns, and the `Reported` facts the built-in parsers return. Every reader
 * past this function takes `ReportedModelRun`, so none re-asks which spelling
 * it got. The old spelling keeps the meaning it had: a number of turns is
 * reported, every token count is reported, and the cost is reported unless
 * `costObserved` is false.
 *
 * Pure.
 */
import type {
  EvalUsage,
  ParsedModelRun,
  ReportedModelRun,
  RunUsage,
} from "./eval-driver.js";
import { reported, unreported, type Reported } from "./reported.js";

/** Why an old-shape run's cost is not a number spent. */
const COST_NOT_OBSERVED = "the parser marked the run's cost as not observed";

type HarnessUsage = Omit<RunUsage, "durationMs">;

/** A spend in the old shape, as `Reported` facts; the parser's duration is not read. */
function usageOfNumbers(u: EvalUsage, cost: Reported<number>): HarnessUsage {
  return {
    costUsd: cost,
    tokens: reported({ input: u.inputTokens, output: u.outputTokens }),
    cacheTokens: reported({
      creation: u.cacheCreationTokens,
      read: u.cacheReadTokens,
    }),
  };
}

/** The parser's spend, `costObserved: false` making its cost unreported. */
function usageOf(p: ParsedModelRun, harness: string): HarnessUsage {
  const notObserved = unreported<number>(harness, COST_NOT_OBSERVED);
  const u = p.usage;
  if ("inputTokens" in u)
    return usageOfNumbers(
      u,
      p.costObserved === false ? notObserved : reported(u.costUsd),
    );
  return p.costObserved === false ? { ...u, costUsd: notObserved } : u;
}

/**
 * `p` with its turn count and spend as `Reported` facts. `harness` names the
 * harness an `unreported` fact made here is about.
 */
export function reportedModelRun(
  p: ParsedModelRun,
  harness: string,
): ReportedModelRun {
  return {
    output: p.output,
    toolCalls: p.toolCalls,
    hooks: p.hooks,
    subagents: p.subagents,
    replies: p.replies,
    ...(p.skills === undefined ? {} : { skills: p.skills }),
    turns: typeof p.turns === "number" ? reported(p.turns) : p.turns,
    usage: usageOf(p, harness),
  };
}
