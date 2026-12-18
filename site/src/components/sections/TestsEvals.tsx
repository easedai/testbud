import { formatTriggerRateReport } from "@engine/eval-format";
import { CodeBlock } from "@/components/CodeBlock";
import { Term } from "@/components/Term";
import { FEATURED_GUIDES } from "@/guides/featured";
import hookTest from "@/snippets/hook-test.ts?raw";
import skillEval from "@/snippets/skill.eval.ts?raw";
import skillLock from "./__fixtures__/tdd-trigger-rate.json";

const REPO = "https://github.com/zernie/testbud/blob/main";
const COVERAGE = `${REPO}/docs/harness-testing.md#whats-covered-today`;
const CHOOSE = `${REPO}/docs/harness-testing.md#test-or-eval`;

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

function PaneView({ pane, ring }: { pane: Pane; ring: string }) {
  return (
    <Term
      title={pane.cmd.split(" ").at(-1)}
      copyText={pane.code}
      className={`self-start ${ring}`}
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

interface Tone {
  readonly muted: string;
  readonly lede: string;
  readonly rule: string;
  /** A hairline around the terminal where the fill is too close to it. */
  readonly ring: string;
}

const PAPER: Tone = {
  muted: "text-muted-foreground",
  lede: "text-foreground/85",
  rule: "border-black/10",
  ring: "",
};

/** Evals sits on the accent hue so the two tiers read apart at a glance. */
const EVAL_TONE: Tone = {
  muted: "text-white/85",
  lede: "text-white",
  rule: "border-white/30",
  ring: "ring-1 ring-white/20",
};

/** One half of the split: edge to edge, its own fill, text held to the
 * page's 1180px column on the outer side. */
function Half({
  kicker,
  title,
  lede,
  checks,
  example,
  pane,
  className,
  tone = PAPER,
}: {
  /** Colours for this half: the two tiers sit side by side, so each has its own. */
  tone?: Tone;
  kicker: string;
  title: string;
  lede: string;
  checks: readonly string[];
  example: string;
  pane: Pane;
  className: string;
}) {
  return (
    <div
      className={`min-w-0 px-6 py-20 sm:py-28 min-[1000px]:row-span-5 min-[1000px]:grid min-[1000px]:grid-rows-subgrid ${className}`}
    >
      <div>
        <p
          className={`mb-4 font-mono text-[12px] uppercase tracking-[0.16em] ${tone.muted}`}
        >
          {kicker}
        </p>
        <h2 className="text-[clamp(34px,4.4vw,48px)] font-semibold leading-[1.05] tracking-[-0.035em]">
          {title}
        </h2>
      </div>
      <p
        className={`mt-5 max-w-[34rem] text-[18px] leading-[1.55] sm:text-[19px] ${tone.lede}`}
      >
        {lede}
      </p>
      <div className="mt-10">
        <p className={`mb-3 text-sm ${tone.muted}`}>Some of what it checks</p>
        <ul className="max-w-[34rem] text-[15px]">
          {checks.map((c) => (
            <li
              key={c}
              className={`border-t py-2.5 last:border-b ${tone.rule}`}
            >
              {c}
            </li>
          ))}
        </ul>
      </div>
      <p className={`mb-3 mt-12 self-end text-sm ${tone.muted}`}>{example}</p>
      <PaneView pane={pane} ring={tone.ring} />
    </div>
  );
}

// The outer padding lines a half's text up with the page's centred 1180px
// column: a percentage here is of the half, so 100% - 590px is the margin a
// centred column leaves on that side.
export function TestsEvals() {
  return (
    <section id="tests" className="border-t border-zinc-200">
      <p className="mx-auto max-w-[1180px] px-6 py-6 text-[15px] text-muted-foreground">
        <span className="text-foreground">Test or eval?</span> If you can write
        the right answer down, test it. If the model decides, eval it.{" "}
        <a
          href={CHOOSE}
          target="_blank"
          rel="noopener noreferrer"
          className="whitespace-nowrap font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
        >
          How to choose →
        </a>
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Half
          kicker="01 · Deterministic"
          title="Tests"
          lede="Check that the setup works: the hook blocks, the skill loads. No model, the same answer every run, so it belongs in CI and fails the build when something breaks."
          checks={TEST_CHECKS}
          example="Example: a force-push guard that stopped blocking."
          pane={TEST}
          className="bg-white min-[1000px]:pl-[max(1.5rem,calc(100%_-_590px_+_1.5rem))] min-[1000px]:pr-14"
        />
        <Half
          kicker="02 · Measured"
          title="Evals"
          lede="Run a real model on your prompts and count how often it does the right thing. Change a skill or a line in CLAUDE.md, run it again, compare."
          checks={EVAL_CHECKS}
          example="Example: does the superpowers TDD skill fire?"
          pane={EVAL}
          tone={EVAL_TONE}
          className="bg-blue-700 text-white min-[1000px]:pl-14 min-[1000px]:pr-[max(1.5rem,calc(100%_-_590px_+_1.5rem))]"
        />
      </div>
      <div className="border-t border-zinc-200 bg-white">
        <p className="mx-auto max-w-[1180px] px-6 py-8 text-[15px] text-muted-foreground">
          Guides for{" "}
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
          <span className="mx-3 hidden text-zinc-300 sm:inline" aria-hidden>
            |
          </span>
          <a
            href={COVERAGE}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 block w-fit font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900 sm:mt-0 sm:inline"
          >
            What you can test, feature by feature →
          </a>
        </p>
        <p className="mx-auto -mt-4 max-w-[1180px] px-6 pb-8 text-[15px] text-muted-foreground">
          Common problems:{" "}
          {FEATURED_GUIDES.map((g, i) => (
            <span key={g.slug}>
              {i > 0 ? " · " : null}
              <a
                href={`./guides/${g.slug}/`}
                className="font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
              >
                {g.label}
              </a>
            </span>
          ))}
          {" · "}
          <a
            href="./guides/"
            className="font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
          >
            All guides
          </a>
        </p>
      </div>
    </section>
  );
}
