import { CopyPill } from "@/components/Term";
import lock from "./__fixtures__/tdd-trigger-rate.json";

// Cost line format: formatCostSummary in src/eval-cost.ts. The numbers are from
// the committed trigger-rate lock (see TestsEvals.tsx), not typed here.
const u = lock.report.usage;
const TOKENS =
  u.totalInputTokens +
  u.totalOutputTokens +
  u.totalCacheCreationTokens +
  u.totalCacheReadTokens;

function Box({ text }: { text: string }) {
  return (
    <div className="relative rounded-[10px] bg-[#18181b] py-3 pl-4 pr-24 font-mono text-sm leading-[1.55] text-[#e4e4e7] [overflow-wrap:anywhere] whitespace-pre-wrap">
      {text}
      <CopyPill text={text} className="absolute right-2.5 top-[9px]" />
    </div>
  );
}

const code = "font-mono text-[13px]";

const CODEX_DOC =
  "https://github.com/zernie/testbud/blob/main/docs/harnesses.md#what-works-on-codex";
const ADAPTER_DOC =
  "https://github.com/zernie/testbud/blob/main/docs/authoring-an-adapter.md";
const HOOKS_DOC =
  "https://github.com/zernie/testbud/blob/main/docs/compiled-hooks.md";
const NEW_ISSUE = "https://github.com/zernie/testbud/issues/new";

export function Start() {
  return (
    <section
      id="start"
      className="band band-start mx-auto w-full max-w-[1180px] px-6"
    >
      <div className="max-w-[760px]">
        <h2 className="section-title">Run it in your repo.</h2>
        <Box text="npx testbud audit" />
        <p className="mt-3 text-[15px] text-muted-foreground">
          To set up tests as well, ask your agent:{" "}
          <span className="text-foreground">
            &ldquo;Set up testbud in this repo: run{" "}
            <code className={code}>npx testbud init</code> and accept the
            defaults.&rdquo;
          </span>
        </p>
        <div className="mt-9 text-[15px]">
          <details className="mb-2.5">
            <summary className="font-semibold">
              Does anything leave my machine?
            </summary>
            <p className="mt-2">
              No files are uploaded. <code className={code}>audit</code> only
              reads files on disk and runs none of your code.{" "}
              <code className={code}>lint</code> also loads your linter config
              to check that a rule is on. The grader on this page fetches only
              the public repo you name, from GitHub&apos;s API, in your browser.
              In a terminal, <code className={code}>audit</code> asks you first
              before it starts your MCP servers or calls a model. Those checks
              use your Claude plan, or your API key if one is set.
            </p>
          </details>
          <details className="mb-2.5">
            <summary className="font-semibold">What do evals cost?</summary>
            <p className="mt-2">
              Evals run on your own Claude subscription, through your{" "}
              <code className={code}>claude</code> CLI. Each run prints what it
              cost, like{" "}
              <code className={code}>
                Spent: {TOKENS.toLocaleString("en-US")} tokens … ~$
                {u.totalCostUsd.toFixed(2)} API-equivalent
              </code>
              ,{" "}
              <code className={code}>
                Billed to: your Claude subscription — $0 metered
              </code>
              . These numbers come from a real run of 30 prompts.
            </p>
          </details>
          <details className="mb-2.5">
            <summary className="font-semibold">
              Do I have to rewrite my CLAUDE.md?
            </summary>
            <p className="mt-2">
              No. <code className={code}>audit</code> and{" "}
              <code className={code}>lint</code> read the CLAUDE.md or AGENTS.md
              you already have, as it is. They also read your hooks, skills and
              subagents, in a repo, a plugin or a marketplace. You keep editing
              the markdown.
            </p>
          </details>
          <details className="mb-2.5">
            <summary className="font-semibold">
              Does it work with Codex, Cursor or other agents?
            </summary>
            <ul className="mt-2 list-disc pl-5">
              <li>
                <b>Claude Code:</b> yes, everything on this page.
              </li>
              <li>
                <b>Codex:</b> support is in progress.{" "}
                <code className={code}>lint</code> and{" "}
                <code className={code}>audit</code> read AGENTS.md today. Hooks
                and some skill fields are not supported yet.{" "}
                <a className="underline" href={CODEX_DOC}>
                  See what works on Codex
                </a>
                .
              </li>
              <li>
                <b>Cursor, Gemini, OpenCode and others:</b> not yet.{" "}
                <a className="underline" href={NEW_ISSUE}>
                  Open an issue
                </a>{" "}
                to ask for yours. Each agent needs one{" "}
                <a className="underline" href={ADAPTER_DOC}>
                  adapter
                </a>
                , and the rest of testbud stays the same.
              </li>
              <li>
                <b>A local model:</b> <code className={code}>audit</code>,{" "}
                <code className={code}>lint</code> and{" "}
                <code className={code}>test</code> don&apos;t call a model, so
                they work whatever model your agent uses. Only{" "}
                <code className={code}>eval</code> runs a model, through your{" "}
                <code className={code}>claude</code> or{" "}
                <code className={code}>codex</code> CLI.
              </li>
            </ul>
          </details>
        </div>
      </div>
      <p className="mt-14 text-[15px] text-muted-foreground">
        Experimental:{" "}
        <a
          href={HOOKS_DOC}
          target="_blank"
          rel="noopener noreferrer"
          className="text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
        >
          compiled hooks
        </a>
        . You write a hook as a typed function, and testbud writes the exit
        codes for it.
      </p>
    </section>
  );
}
