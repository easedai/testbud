import { formatTriggerRateReport } from "@engine/eval-format";
import { Section, SectionLink } from "@/components/Section";
import { TierBody } from "@/components/TierBody";
import type { Run } from "@/components/RunExample";
import skillEval from "@/snippets/skill.eval.ts?raw";
import skillLock from "./__fixtures__/tdd-trigger-rate.json";

const DOCS = "https://github.com/zernie/testbud/blob/main/docs";

/**
 * The Skill eval's output: the CLI's own `formatTriggerRateReport` over the
 * committed lock (`testbud eval --update`), cut to the prompts that missed:
 * the ones that always fire are noise. Lines are cut, never edited.
 */
export function skillEvalOutput(report: typeof skillLock.report): string {
  return formatTriggerRateReport(report)
    .split("\n")
    .filter((line) => !line.startsWith("  1.00 "))
    .join("\n");
}

const EVAL: Run = {
  code: skillEval,
  cmd: "npx testbud eval tdd.eval.ts",
  output: skillEvalOutput(skillLock.report),
};

/** What an eval measures today: runnable examples under examples/harness/. */
const CHECKS = [
  "A skill fires on the prompts it should",
  "The model follows a rule in CLAUDE.md",
  "A skill takes prompts meant for another one",
] as const;

/** `#evals`: the real-model tier, a trigger-rate eval and its committed result. */
export function Evals() {
  return (
    <Section
      id="evals"
      tint
      title="Measure what the model does."
      lead={
        <>
          <a
            href={`${DOCS}/harness-testing.md#test-or-eval`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
          >
            If you can write the right answer down, test it. If the model
            decides, eval it.
          </a>{" "}
          An eval counts how often a real model does the right thing.
        </>
      }
    >
      <TierBody
        checks={CHECKS}
        caption="Example: does the superpowers TDD skill fire?"
        run={EVAL}
        link={
          <SectionLink href={`${DOCS}/evals.md`}>How evals work →</SectionLink>
        }
      />
    </Section>
  );
}
