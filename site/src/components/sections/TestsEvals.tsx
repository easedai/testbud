import { Badge } from "@/components/ui/badge";
import { formatEvalReport, formatTriggerRateReport } from "@engine/eval-format";
import type { EvalReport } from "testbud";
import { CodeBlock } from "@/components/CodeBlock";
import { Tabs } from "@/components/Tabs";
import { Term } from "@/components/Term";
import claudeMdTest from "@/snippets/claude-md-test.ts?raw";
import claudeMdEval from "@/snippets/claude-md.eval.ts?raw";
import hookTest from "@/snippets/hook-test.ts?raw";
import hookEval from "@/snippets/hook.eval.ts?raw";
import skillTest from "@/snippets/skill-test.ts?raw";
import skillEval from "@/snippets/skill.eval.ts?raw";
import subagentTest from "@/snippets/subagent-test.ts?raw";
import subagentEval from "@/snippets/subagent.eval.ts?raw";
import claudeMdLock from "./__fixtures__/claude-md-followed.json";
import skillLock from "./__fixtures__/tdd-trigger-rate.json";

const REPO = "https://github.com/zernie/testbud/blob/main";
const COVERAGE = `${REPO}/docs/harness-testing.md#whats-covered-today`;

// The failure line is the message `check.hook(..., { blocked: true })` builds in
// src/check.ts (`firedAlone`); `assertChecks` prefixes "  ✗ ", and the summary
// ("0 passed, 1 failed.") is `formatScriptSummary` in
// src/adapters/claude-code/run-scripts.ts.
const HOOK_TEST_OUTPUT = `  ✗ expected the hook to block PreToolUse, but it allowed (exit 0)
0 passed, 1 failed.`;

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

/**
 * The CLAUDE.md eval's output: the CLI's own `formatEvalReport` over its
 * committed lock. The cast is the one `readLock` (src/eval-lock.ts) makes: the
 * lock is machine-written, and JSON widens its literal `kind` tags to string.
 */
export function claudeMdEvalOutput(report: unknown): string {
  return formatEvalReport(report as EvalReport, { baseline: "without" });
}

interface Pane {
  readonly code: string;
  readonly cmd: string;
  /** Real output: derived from the source's printers or a committed lock. None when nothing was recorded. */
  readonly output?: string;
  /** What this test needs beyond Node, when it needs more. */
  readonly needs?: string;
}

interface Surface {
  readonly label: string;
  /**
   * A caveat shown at the top of the tab's content. Two kinds, because they
   * are different facts: `experimental` means the API shown may change;
   * `limit` means a stable API that proves less than a reader might assume.
   */
  readonly note?: {
    readonly kind: "experimental" | "limit";
    readonly text: string;
  };
  readonly test: Pane;
  readonly eval: Pane;
  /** The surface's full checking guide: one example per tab, the rest there. */
  readonly guide: { readonly text: string; readonly doc: string };
}

const NOTE_LABEL = {
  experimental: "Experimental",
  limit: "Limit",
} as const satisfies Record<NonNullable<Surface["note"]>["kind"], string>;

const SURFACES: readonly Surface[] = [
  {
    label: "CLAUDE.md",
    note: {
      kind: "limit",
      text: "The test proves your CLAUDE.md reached the model, not that it is followed. Following is the eval.",
    },
    test: {
      code: claudeMdTest,
      cmd: "npx testbud test claude-md.test.ts",
      needs: "Needs the claude CLI, no key.",
    },
    eval: {
      code: claudeMdEval,
      cmd: "npx testbud eval claude-md.eval.ts",
      output: claudeMdEvalOutput(claudeMdLock.report),
    },
    guide: {
      text: "Every way to check a CLAUDE.md",
      doc: "docs/checking/instruction-files.md",
    },
  },
  {
    label: "Skill",
    test: {
      code: skillTest,
      cmd: "npx testbud test skill.test.ts",
      needs: "Needs the claude CLI, no key.",
    },
    eval: {
      code: skillEval,
      cmd: "npx testbud eval tdd.eval.ts",
      output: skillEvalOutput(skillLock.report),
    },
    guide: {
      text: "Firing is one skill eval. Others score its output, its cost, prompts it steals from sibling skills, and what it tries to do",
      doc: "docs/checking/skills.md#3-eval-real-model",
    },
  },
  {
    label: "Subagent",
    note: {
      kind: "experimental",
      text: "The result contract API may change. Enforcing the subagent's tool list in a live session is not solved yet.",
    },
    test: { code: subagentTest, cmd: "npx testbud test subagent.test.ts" },
    eval: { code: subagentEval, cmd: "npx testbud eval subagent.eval.ts" },
    guide: {
      text: "Every way to check a subagent",
      doc: "docs/checking/subagents.md",
    },
  },
  {
    label: "Hook",
    test: {
      code: hookTest,
      cmd: "npx testbud test hook.test.ts",
      output: HOOK_TEST_OUTPUT,
    },
    eval: { code: hookEval, cmd: "npx testbud eval hook.eval.ts" },
    guide: { text: "Every way to check a hook", doc: "docs/checking/hooks.md" },
  },
];

function PaneView({ pane }: { pane: Pane }) {
  return (
    <Term copyText={pane.code}>
      <CodeBlock
        code={pane.code.trim()}
        language="typescript"
        className="rounded-none border-0 bg-transparent! p-0! text-[12px]"
      />
      <pre className="mt-5">
        <span className="t-mut">$</span> {pane.cmd}
      </pre>
      {pane.output ? <pre className="mt-1">{pane.output}</pre> : null}
    </Term>
  );
}

function Column({
  title,
  line,
  pane,
}: {
  title: string;
  line: string;
  pane: Pane;
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
        {title}
      </h3>
      <p className="mb-5 mt-1.5 text-muted-foreground">
        {pane.needs ? `${line} ${pane.needs}` : line}
      </p>
      <PaneView pane={pane} />
    </div>
  );
}

export function TestsEvals() {
  return (
    <section
      id="tests"
      className="band band-tint mx-auto w-full max-w-[1180px] px-6"
    >
      <h2 className="section-title mb-4">Test your setup like code.</h2>
      <p className="mb-9 max-w-[600px] text-[19px] text-muted-foreground">
        A test checks your CLAUDE.md, skill, subagent or hook works as built. An
        eval measures whether the model follows it.
      </p>
      <Tabs id="surface" tabs={SURFACES.map((s) => ({ label: s.label }))}>
        {(i) => {
          const s = SURFACES[i];
          if (!s) return null;
          return (
            <>
              {s.note ? (
                <p className="-mt-2 mb-6 text-[15px] text-muted-foreground">
                  <Badge
                    variant="signal"
                    className="mr-2 px-1.5 py-0 align-middle text-[10px] leading-4"
                  >
                    {NOTE_LABEL[s.note.kind]}
                  </Badge>
                  {s.note.text}
                </p>
              ) : null}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-14 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:gap-16">
                <Column
                  title="Tests"
                  line="Deterministic. No model. Runs in CI."
                  pane={s.test}
                />
                <Column
                  title="Evals"
                  line="A real model on your Claude subscription. Prints the token bill."
                  pane={s.eval}
                />
              </div>
              <a
                href={`${REPO}/${s.guide.doc}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-8 inline-block text-[15px] font-medium text-accent no-underline hover:underline"
              >
                {s.guide.text} ›
              </a>
            </>
          );
        }}
      </Tabs>
      <a
        href={COVERAGE}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 block text-[15px] font-medium text-accent no-underline hover:underline"
      >
        What each surface covers today ›
      </a>
    </section>
  );
}
