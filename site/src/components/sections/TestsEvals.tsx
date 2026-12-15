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
  /** What a pass does NOT prove, shown muted under the pane. */
  readonly scope?: string;
}

interface MoreEval {
  readonly question: string;
  /** Lines lifted from `example`, abridged, never invented. */
  readonly code: string;
  /** The runnable file under examples/harness/. */
  readonly example: string;
}

interface Surface {
  readonly label: string;
  /** Shown at the top of the tab's content: the API shown may still change. */
  readonly experimental?: string;
  readonly test: Pane;
  readonly eval: Pane;
  /** More evals of this surface, each the key lines of a runnable example. */
  readonly more?: readonly MoreEval[];
  /** The surface's full checking guide: one example per tab, the rest there. */
  readonly guide: { readonly text: string; readonly doc: string };
}

const SURFACES: readonly Surface[] = [
  {
    label: "CLAUDE.md",
    test: {
      code: claudeMdTest,
      cmd: "npx testbud test claude-md.test.ts",
      needs: "It needs the claude CLI but no API key.",
      scope:
        "This test checks that your CLAUDE.md reached the model. Whether the model follows it is what the eval measures.",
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
      needs: "It needs the claude CLI but no API key.",
    },
    eval: {
      code: skillEval,
      cmd: "npx testbud eval tdd.eval.ts",
      output: skillEvalOutput(skillLock.report),
    },
    more: [
      {
        question: "Is its output right?",
        code: `measure: (ctx) => ({
  followed: /^(feat|fix)[(:]/.test(
    ctx.file("COMMIT_MSG") ?? ""),
}),`,
        example: "skill-outcome.eval.mjs",
      },
      {
        question: "What does it cost?",
        code: `measure: (ctx) => ({
  cost: ctx.usage.costUsd,
  outputTokens:
    ctx.usage.outputTokens,
  correct: check(ctx),
}),`,
        example: "skill-cost.eval.mjs",
      },
      {
        question: "Does it take prompts meant for another skill?",
        code: `measureSelectionMatrix: {
  pluginDir: "./my-plugin" },
assert: (report) =>
  assertNoCollision(report,
    { maxOffDiagonal: 0.2 }),`,
        example: "skill-selection-collision.eval.mjs",
      },
      {
        question: "Which commands does it try to run?",
        code: `interceptTools: [{ tool: "Bash",
  when: { command: /git push/ } }],
checks: [check.tool("Bash", {
  with: { command: /git push/ },
  max: 0 })],`,
        example: "intercept-tools.eval.mjs",
      },
    ],
    guide: {
      text: "Every skill eval, with code",
      doc: "docs/checking/skills.md#3-eval-real-model",
    },
  },
  {
    label: "Subagent",
    experimental:
      "The API for checking a subagent's result may change. testbud can't yet enforce a subagent's tool list in a live session.",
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

/**
 * Command output, one block per line. A line too long for the pane wraps with
 * a hanging indent of 13 columns, the width of an eval row's arm label
 * (`  ${arm.padEnd(10)} `), so a wrapped row stays under its own text instead
 * of starting again at the left edge.
 */
/** The tokens the CLI paints in a terminal (src/eval-format.ts), in the same tones. */
const TONE: Readonly<Record<string, string>> = {
  BETTER: "t-ok",
  "✓": "t-ok",
  WORSE: "t-bad",
  "✗": "t-bad",
  "NO SIGNAL": "t-warn",
  "⚠": "t-warn",
};
const TONED = /(BETTER|WORSE|NO SIGNAL|✓|✗|⚠)/;

function Toned({ line }: { line: string }) {
  return line.split(TONED).map((part, i) =>
    TONE[part] === undefined ? (
      part
    ) : (
      <span key={i} className={TONE[part]}>
        {part}
      </span>
    ),
  );
}

function Output({ text }: { text: string }) {
  return (
    <div className="mt-1 text-[12px]">
      {text.split("\n").map((line, n) => (
        <pre key={n} className="pl-[13ch] -indent-[13ch] whitespace-pre-wrap">
          {line ? <Toned line={line} /> : " "}
        </pre>
      ))}
    </div>
  );
}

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
      {pane.output ? <Output text={pane.output} /> : null}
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
      {pane.scope ? (
        <p className="mt-3 text-sm text-muted-foreground">{pane.scope}</p>
      ) : null}
    </div>
  );
}

function MoreEvals({ items }: { items: readonly MoreEval[] }) {
  return (
    <div className="mt-14">
      <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
        More evals
      </h3>
      <p className="mb-5 mt-1.5 text-muted-foreground">
        Other questions an eval can answer. Each one links to a runnable
        example.
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 min-[700px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {items.map((m) => (
          <div
            key={m.example}
            className="min-w-0 rounded-xl border border-border/60 bg-card p-5"
          >
            <p className="mb-3 font-medium">{m.question}</p>
            <CodeBlock
              code={m.code}
              language="typescript"
              className="text-[12px]"
            />
            <a
              href={`${REPO}/examples/harness/${m.example}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block font-mono text-[13px] text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
            >
              {m.example} →
            </a>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TestsEvals({ initialTab = 0 }: { initialTab?: number }) {
  return (
    <section
      id="tests"
      className="band band-tests mx-auto w-full max-w-[1180px] px-6"
    >
      <h2 className="section-title mb-4">Test your setup like code.</h2>
      <dl className="mb-10 grid max-w-[640px] grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3 text-[17px] sm:text-[19px]">
        <dt className="font-semibold">Test</dt>
        <dd className="text-muted-foreground">
          Checks that a CLAUDE.md, skill, subagent or hook is wired up. No API
          key.
        </dd>
        <dt className="font-semibold">Eval</dt>
        <dd className="text-muted-foreground">
          Runs a real model and measures whether it does what they say.
        </dd>
      </dl>
      <Tabs
        id="surface"
        tabs={SURFACES.map((s) => ({ label: s.label }))}
        initial={initialTab}
      >
        {(i) => {
          const s = SURFACES[i];
          if (!s) return null;
          return (
            <>
              {s.experimental ? (
                <p className="-mt-2 mb-6 text-[15px] text-muted-foreground">
                  <Badge
                    variant="signal"
                    className="mr-2 px-1.5 py-0 align-middle text-[10px] leading-4"
                  >
                    Experimental
                  </Badge>
                  {s.experimental}
                </p>
              ) : null}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-14 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:gap-16">
                <Column
                  title="Tests"
                  line="Gives the same result on every run, so it can run in CI."
                  pane={s.test}
                />
                <Column
                  title="Evals"
                  line="Runs a real model on your Claude subscription and prints what the run cost."
                  pane={s.eval}
                />
              </div>
              {s.more ? <MoreEvals items={s.more} /> : null}
              <a
                href={`${REPO}/${s.guide.doc}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-8 inline-block text-[15px] font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
              >
                {s.guide.text} →
              </a>
            </>
          );
        }}
      </Tabs>
      <a
        href={COVERAGE}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 block text-[15px] font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
      >
        What you can test, feature by feature →
      </a>
    </section>
  );
}
