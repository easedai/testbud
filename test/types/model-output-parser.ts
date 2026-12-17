/**
 * Type-level constraint: a third-party `ModelOutputParser` written against the
 * pre-`Reported` port (plain-number `turns`, an `EvalUsage` spend and an
 * optional `costObserved`) still compiles against `testbud/harness/kit`, and
 * so does one written against the `Reported` port.
 *
 * Compiled with `tsc --noEmit` (npm run test:types); never executed.
 * `// @ts-expect-error` marks must-NOT-compile cases.
 */
import type {
  ModelOutputParser,
  ParsedModelRun,
  RunOut,
} from "../../dist/entries/harness/kit.js";
import type {
  EvalUsage,
  Facts,
  HookFacts,
  SkillFacts,
  SubagentTrace,
  ToolCall,
} from "../../dist/entries/index.js";

/** The port's result as the earlier release declared it, field for field. */
interface EarlierParsedModelRun {
  readonly turns: number;
  readonly output: string;
  readonly toolCalls: ToolCall[];
  readonly hooks: HookFacts;
  readonly subagents: SubagentTrace[];
  readonly replies: Facts<string>;
  readonly skills?: SkillFacts;
  readonly usage: EvalUsage;
  readonly costObserved?: boolean;
}

const noHooks: HookFacts = {
  observable: false,
  declared: [],
  harness: "mine",
  why: "no hook lines",
};

// Guards: a parser typed against the earlier result still fits the port.
const earlier = (out: RunOut): EarlierParsedModelRun => ({
  turns: 2,
  output: out.stdout,
  toolCalls: [],
  hooks: noHooks,
  subagents: [],
  replies: { observable: true, items: [] },
  usage: {
    costUsd: 0,
    durationMs: 10,
    inputTokens: 1,
    outputTokens: 2,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
  },
  costObserved: false,
});
export const earlierParser: ModelOutputParser = earlier;

// Guards: a literal annotated `ParsedModelRun` in the earlier spelling compiles.
export const earlierLiteral: ParsedModelRun = earlier({ code: 0, stdout: "" });

// Guards: the `Reported` spelling fits the same port.
export const reportedParser: ModelOutputParser = (out) => ({
  turns: { state: "unreported", harness: "mine", why: "no turn event" },
  output: out.stdout,
  toolCalls: [],
  hooks: noHooks,
  subagents: [],
  replies: { observable: true, items: [] },
  usage: {
    costUsd: { state: "reported", value: 0.1 },
    tokens: { state: "reported", value: { input: 1, output: 2 } },
    cacheTokens: { state: "unreported", harness: "mine", why: "none" },
  },
});

export const notABoolean: ParsedModelRun = {
  ...earlier({ code: 0, stdout: "" }),
  // @ts-expect-error -- costObserved is a boolean, not a reason string
  costObserved: "no",
};
