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
    <Term copyText={pane.code}>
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
      <p className="mb-5 mt-1.5 text-muted-foreground">{line}</p>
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
      <h2 className="section-title mb-10">Test your setup like code.</h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-14 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:gap-16">
        <Column
          title="Tests"
          line="Does your guard still block? A test sends your hook the event Claude Code would, with no model and no key, and fails CI the day it lets a force-push through."
          pane={TEST}
        />
        <Column
          title="Evals"
          line="Does your skill fire? A real model gets ten phrasings of one request, three times each, and you see the ones it missed."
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
