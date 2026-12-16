import { formatTriggerRateReport } from "@engine/eval-format";
import { CodeBlock } from "@/components/CodeBlock";
import { Term } from "@/components/Term";
import hookTest from "@/snippets/hook-test.ts?raw";
import skillEval from "@/snippets/skill.eval.ts?raw";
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

interface Pane {
  readonly code: string;
  readonly cmd: string;
  /** Real output: derived from the source's printers or a committed lock. */
  readonly output: string;
}

const TEST: Pane = {
  code: hookTest,
  cmd: "npx testbud test hook.test.ts",
  output: HOOK_TEST_OUTPUT,
};

const EVAL: Pane = {
  code: skillEval,
  cmd: "npx testbud eval tdd.eval.ts",
  output: skillEvalOutput(skillLock.report),
};

// What each tier can check today: the shipped (✅) cells of the coverage table
// in docs/harness-testing.md#whats-covered-today. The eval rows are the
// runnable examples under examples/harness/.
const TEST_CHECKS = [
  "A hook blocks or allows a command",
  "Which files a hook writes and which hosts it calls",
  "A skill loads, resolves and has a usable description",
  "CLAUDE.md and an output style reach the model",
  "settings.json is applied",
] as const;

const EVAL_CHECKS = [
  "A skill fires on the prompts it should",
  "The model follows a rule in CLAUDE.md",
  "A skill's output is right, and what it costs",
  "A skill takes prompts meant for another one",
  "Which commands the model tries to run",
] as const;

/** Every way to check each feature lives in its guide, not on this page. */
const GUIDES: readonly { readonly text: string; readonly doc: string }[] = [
  { text: "CLAUDE.md", doc: "docs/checking/instruction-files.md" },
  { text: "skills", doc: "docs/checking/skills.md" },
  { text: "subagents", doc: "docs/checking/subagents.md" },
  { text: "hooks", doc: "docs/checking/hooks.md" },
];

/**
 * Command output, one block per line. A line too long for the pane wraps with
 * a hanging indent of 8 columns, the width of a trigger-rate row's rate
 * (`  0.00  `), so a wrapped row stays under its own text instead of starting
 * again at the left edge.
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
        <pre key={n} className="pl-[8ch] -indent-[8ch] whitespace-pre-wrap">
          {line ? <Toned line={line} /> : " "}
        </pre>
      ))}
    </div>
  );
}

function PaneView({ pane }: { pane: Pane }) {
  return (
    <Term
      title={pane.cmd.split(" ").at(-1)}
      copyText={pane.code}
      className="self-start"
    >
      <CodeBlock
        code={pane.code.trim()}
        language="typescript"
        className="rounded-none border-0 bg-transparent! p-0! text-[12px]"
      />
      <pre className="mt-5">
        <span className="t-mut">$</span> {pane.cmd}
      </pre>
      <Output text={pane.output} />
    </Term>
  );
}

function Column({
  title,
  line,
  checks,
  example,
  pane,
  kicker,
  className,
}: {
  /** Small label over the heading: what kind of check this tier is. */
  kicker: string;
  className?: string;
  title: string;
  line: string;
  checks: readonly string[];
  example: string;
  pane: Pane;
}) {
  return (
    <div
      className={`min-w-0 min-[1000px]:row-span-6 min-[1000px]:grid min-[1000px]:grid-rows-subgrid ${className ?? ""}`}
    >
      <p className="mb-3 font-mono text-[12px] uppercase tracking-[0.16em] text-muted-foreground">
        {kicker}
      </p>
      <h3 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.03em]">
        {title}
      </h3>
      <p className="mb-5 mt-1.5 text-muted-foreground">{line}</p>
      <div className="mb-6">
        <p className="mb-2 text-[15px] text-muted-foreground">
          Among other things, it checks:
        </p>
        <ul className="space-y-1.5 text-[15px]">
          {checks.map((c) => (
            <li key={c} className="flex gap-2.5">
              <span className="text-muted-foreground" aria-hidden>
                ·
              </span>
              {c}
            </li>
          ))}
        </ul>
      </div>
      <p className="mb-3 self-end text-sm text-muted-foreground">{example}</p>
      <PaneView pane={pane} />
    </div>
  );
}

export function TestsEvals() {
  return (
    <section
      id="tests"
      className="band band-tests mx-auto w-full max-w-[1180px] px-6"
    >
      <h2 className="section-title mb-10">Tests and evals.</h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-14 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:gap-0">
        <Column
          kicker="01 · Deterministic"
          className="min-[1000px]:pr-14"
          title="Tests"
          line="A test checks that your setup works: the hook blocks, the skill loads. Same answer every run, no model, so it runs in CI and fails loudly where your setup fails silently."
          checks={TEST_CHECKS}
          example="In code: a force-push guard that stopped blocking."
          pane={TEST}
        />
        <Column
          kicker="02 · Measured"
          className="border-t border-zinc-200 pt-14 min-[1000px]:border-l min-[1000px]:border-t-0 min-[1000px]:pl-14 min-[1000px]:pt-0"
          title="Evals"
          line="Change a skill or a line in CLAUDE.md and you get no signal whether it helped. An eval runs a real model on your prompts and counts how often it does the right thing, so you can compare before and after."
          checks={EVAL_CHECKS}
          example="In code: does the superpowers TDD skill fire?"
          pane={EVAL}
        />
      </div>
      <p className="mt-10 text-[15px] text-muted-foreground">
        Every way to check{" "}
        {GUIDES.map((g, i) => (
          <span key={g.doc}>
            {i > 0 ? " · " : null}
            <a
              href={`${REPO}/${g.doc}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
            >
              {g.text}
            </a>
          </span>
        ))}
      </p>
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
