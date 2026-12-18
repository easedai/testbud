import type { ReactNode } from "react";
import { Copy, Check } from "lucide-react";
import { Term, useCopy } from "@/components/Term";

const REPO = "https://github.com/zernie/testbud";

// Real output of `node dist/cli.js audit --no-html --no-json`, captured
// 2026-12-15 on a fixture repo named my-app: a CLAUDE.md importing `@docs/conventions.md`
// (the file is not there), a subagent `reviewer` listing tools Read, Grep,
// Bassh (typo) and a skill `release` whose description is "Helps.". Lines are
// cut, never edited: the harness line and the executing-checks note are left
// out. Re-capture it the same way; never hand-edit the numbers.
const AUDIT_OUTPUT = `$ npx testbud audit
my-app                                                 D  64/100
  1 skill · 1 agent
────────────────────────────────────────────────────────────────

  Wiring      74  ⚠ 1 skill has no usable description
  Safety      90  ⚠ 1 skill can leak data
  Coverage     –  ○ 0/2 tested · evals not run

  ℹ 1 info finding, not graded · run with --verbose

Fix first
  1. subagent reviewer asks for "Bassh", which is not a real
     tool
     → use "Bash"
                                          subagent-tool-contract

  2. 1 skill inherits every tool because it has no
     \`disallowed-tools:\` line
     → add \`disallowed-tools: WebFetch, WebSearch, Bash\`
     release                                     lethal-trifecta

  3. CLAUDE.md imports a file that is not there:
     @docs/conventions.md
     CLAUDE.md:3                     instruction-import-resolves

  +1 more · run with --verbose`;

/** A status glyph's colour: charged, failing, clean, or not graded. */
const GLYPH: Record<string, string> = {
  "⚠": "t-warn",
  "✗": "t-bad",
  "✓": "t-ok",
  "○": "t-mut",
};

/** One output line, tinted by what it is. Colour is presentation only. */
function AuditLine({ line }: { line: string }): ReactNode {
  if (line.startsWith("$ ")) {
    return (
      <>
        <span className="t-mut">$</span>
        {line.slice(1)}
      </>
    );
  }
  // The header: the repo, then a letter and the score out of 100.
  if (/ [A-F] {2}\d+\/100$/.test(line))
    return <b className="t-warn font-bold">{line}</b>;
  if (line === "Fix first") return <b className="font-bold">{line}</b>;
  // A fix's edit, its location and rule, the tip and the "+N more" footer sit deeper.
  if (
    line.startsWith(" ".repeat(5)) ||
    line.startsWith("  +") ||
    line.startsWith("  ℹ")
  )
    return <span className="t-mut">{line}</span>;
  // A ring row: name and number, then one status glyph.
  const row = /^( {2}\S.*? {2})([⚠✗✓○])(.*)$/u.exec(line);
  if (row) {
    return (
      <>
        {row[1]}
        <span className={GLYPH[row[2] ?? ""]}>{row[2]}</span>
        {row[3]}
      </>
    );
  }
  return line;
}

const NAV_LINK =
  "ml-[22px] text-sm text-muted-foreground no-underline transition-colors hover:text-foreground";

/** What each command catches, in the order a user meets them; each links to its section. */
const STEPS: readonly (readonly [string, string, string])[] = [
  ["audit", "finds what is already broken", "#try"],
  ["test", "fails CI when a hook or skill breaks", "#tests"],
  ["eval", "measures whether Claude follows a rule", "#tests"],
];

export function Hero() {
  const cmd = useCopy("npx testbud audit");
  return (
    <header className="mx-auto w-full max-w-[1180px] px-6">
      <nav className="flex items-center justify-between py-[22px]">
        <a href="./" className="flex items-center gap-2 no-underline">
          <img
            src="./logo.png"
            alt=""
            className="h-7 w-7 rounded-md"
            width={28}
            height={28}
          />
          <span className="text-sm font-semibold">testbud</span>
        </a>
        <span>
          <a
            href={`${REPO}/blob/main/docs/README.md`}
            target="_blank"
            rel="noopener noreferrer"
            className={NAV_LINK}
          >
            Docs
          </a>
          <a
            href={REPO}
            target="_blank"
            rel="noopener noreferrer"
            className={NAV_LINK}
          >
            GitHub
          </a>
        </span>
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-10 pb-16 pt-6 sm:pt-12 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,600px)] min-[1000px]:gap-14">
        <div className="min-w-0 min-[1000px]:pt-6">
          <h1 className="mb-8 text-[clamp(30px,4.2vw,46px)] font-bold leading-[1.1] tracking-[-0.03em]">
            Your Claude Code setup is code.
            <br />
            Why isn&apos;t it tested?
          </h1>
          <p className="mb-8 max-w-[480px] text-base leading-[1.6] text-foreground/80 sm:text-lg">
            We gave Claude one CLAUDE.md rule. It broke it in{" "}
            <a
              href={`${REPO}/blob/main/examples/evals/repo-root.eval.ts`}
              className="underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900"
            >
              7 of 10 runs
            </a>
            , and nothing warned us.
          </p>
          <dl className="mb-10 grid max-w-[480px] grid-cols-[auto_1fr] items-baseline gap-x-5 gap-y-3 text-[15px]">
            {STEPS.map(([verb, what, href]) => (
              <div key={verb} className="contents">
                <dt className="font-mono text-muted-foreground">{verb}</dt>
                <dd>
                  <a
                    href={href}
                    className="text-foreground/80 no-underline transition-colors hover:text-foreground hover:underline hover:underline-offset-4"
                  >
                    {what}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mb-2 text-sm font-medium">Start with an audit:</p>
          <div className="inline-flex items-center gap-3 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 font-mono text-[15px]">
            <span>
              <span className="select-none text-muted-foreground">$ </span>
              npx testbud audit
            </span>
            <button
              type="button"
              onClick={cmd.copy}
              aria-label="Copy command: npx testbud audit"
              className="text-muted-foreground hover:text-foreground"
            >
              {cmd.copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden />
              )}
            </button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Runs on your machine. No API key, nothing uploaded.
          </p>
        </div>

        <div className="min-w-0 text-left">
          <Term title="~/my-app" className="term-fit">
            {AUDIT_OUTPUT.split("\n").map((line, n) => (
              <pre key={n}>
                <AuditLine line={line} />
                {"\n"}
              </pre>
            ))}
          </Term>
        </div>
      </div>
    </header>
  );
}
