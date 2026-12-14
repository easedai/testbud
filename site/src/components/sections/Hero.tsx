import type { ReactNode } from "react";
import { Copy, Check } from "lucide-react";
import { Term, useCopy } from "@/components/Term";

const REPO = "https://github.com/zernie/testbud";

// Real output of `node dist/cli.js audit --no-html --no-json`, captured
// 2026-12-14 on a fixture repo: a CLAUDE.md importing `@docs/conventions.md`
// (the file is not there), a subagent `reviewer` listing tools Read, Grep,
// Bassh (typo) and a skill `release` whose description is "Helps.". Lines are
// cut, never edited: the harness line and the executing-checks note are left
// out. Re-capture it the same way; never hand-edit the numbers.
const AUDIT_OUTPUT = `$ npx testbud audit
testbud audit · hero-fixture                           D  64/100
  1 skill · 1 agent
────────────────────────────────────────────────────────────────

  Wiring      74  ⚠ 1 skill has no description
  Safety      90  ⚠ 1 skill can leak data
  Coverage     –  ○ 0/2 tested · evals not run

  ℹ 1 tip, doesn't change your grade · run with --verbose

Fix first
  1. reviewer asks for "Bassh", which is not a real tool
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

      <div className="mx-auto max-w-[860px] pt-8 text-center sm:pt-[104px]">
        <h1 className="mb-6 text-[clamp(36px,7vw,88px)] sm:mb-9 font-bold leading-[1.02] tracking-[-0.045em]">
          Lint and test your <br />
          <span style={{ whiteSpace: "nowrap" }}>
            <span className="text-accent">Claude Code</span> setup.
          </span>
        </h1>
        <p className="mx-auto mb-7 max-w-[560px] text-base sm:mb-9 sm:text-lg leading-[1.5] text-foreground/80 sm:text-[21px]">
          Rules that point at nothing. Hooks that never block. Skills that never
          fire. None of them throws an error.
        </p>
        <button
          type="button"
          onClick={cmd.copy}
          aria-label="Copy command: npx testbud audit"
          className="inline-flex items-center gap-2.5 rounded-full border border-[#d9d3c5] bg-transparent px-[18px] py-3 font-mono text-[15px] text-foreground"
        >
          npx testbud audit
          {cmd.copied ? (
            <Check className="h-3.5 w-3.5 opacity-70" aria-hidden />
          ) : (
            <Copy className="h-3.5 w-3.5 opacity-50" aria-hidden />
          )}
        </button>
        <p className="mt-3 text-sm text-muted-foreground">
          Runs locally. No API key. Nothing uploaded.
        </p>

        <div className="mx-auto mt-8 max-w-[860px] text-left sm:mt-[72px]">
          <Term copyText={AUDIT_OUTPUT}>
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
