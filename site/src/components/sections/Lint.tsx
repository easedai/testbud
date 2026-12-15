import { CodeBlock } from "@/components/CodeBlock";
import { Term } from "@/components/Term";

const DOCS = "https://github.com/zernie/testbud/blob/main/docs";

// A spec names the rule in TypeScript; the spec API is `testbud/spec`
// (docs/verifying-instruction-files.md). The same rule can be a comment in
// CLAUDE.md instead, which the line under the example says.
const SPEC = `import { instructionFile, enforce } from "testbud/spec";

export default instructionFile({
  rules: {
    logging: enforce("eslint/no-console",
      "Route output through logger.ts"),
  },
});`;

// Real output of `npx testbud compile` on SPEC, captured 2026-12-15 in a
// project whose eslint config turns `no-console` off. Lines are cut, never
// edited: the blank line and the closing summary are left out. Exit code 1.
const RULE_OUTPUT = `✗ CLAUDE.md.spec.ts: 1 error
  [invalid-rule] Rule "eslint/no-console" exists but is disabled in eslint config (eslint/no-console)
  → CLAUDE.md was not written; the previous version is left in place.`;

// Real output of `testbud lint`, captured 2026-11-27: a 64,813-char CLAUDE.md
// with a recorded baseline, then one line added. Do not hand-edit the numbers.
const CREEP_OUTPUT = `$ npx testbud lint
✗ [context-creep] always-loaded context is over the harness's limit: instructions 64,874 chars, limit 40,000 (the harness's own) — 24,874 over
  Grew 64,813 → 64,874 chars (+61) over the recorded baseline. Changed: CLAUDE.md (instructions) +61.
1 finding(s): 1 error, 0 warning — exit 2`;

function DocLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-4 inline-block text-[15px] font-medium text-foreground underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-900"
    >
      {children}
    </a>
  );
}

export function Lint() {
  return (
    <section
      id="lint"
      className="band band-lint mx-auto w-full max-w-[1180px] px-6"
    >
      <h2 className="section-title">Check the rules your CLAUDE.md names.</h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-14 min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:gap-16">
        <div className="min-w-0">
          <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
            A rule your linter switched off
          </h3>
          <p className="mb-5 mt-1.5 text-muted-foreground">
            Put a linter rule in a spec file. testbud checks that the rule
            exists and is turned on, and won't write CLAUDE.md until it is.
          </p>
          <Term
            title="CLAUDE.md.spec.ts"
            copyText={`${SPEC}\n\n$ npx testbud compile\n${RULE_OUTPUT}`}
          >
            <CodeBlock
              code={SPEC}
              language="typescript"
              className="rounded-none border-0 bg-transparent! p-0! text-[12px]"
            />
            <pre className="mt-5">
              <span className="t-mut">$</span> npx testbud compile
            </pre>
            <pre className="mt-1 whitespace-pre-wrap">
              {RULE_OUTPUT.split("\n").map((line, i) => (
                <span key={line} className={i === 0 ? "t-bad block" : "block"}>
                  {line}
                </span>
              ))}
            </pre>
          </Term>
          <p className="mt-3 text-sm text-muted-foreground">
            No TypeScript? The same rule works as a comment in your CLAUDE.md.
          </p>
          <DocLink href={`${DOCS}/verifying-instruction-files.md`}>
            How lint works →
          </DocLink>
        </div>
        <div className="min-w-0">
          <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
            A CLAUDE.md that keeps growing
          </h3>
          <p className="mb-5 mt-1.5 text-muted-foreground">
            Claude Code loads it into each session, so it costs tokens each
            time. <code className="font-mono text-[15px]">lint</code> fails when
            it grows past the size you recorded.
          </p>
          <Term copyText={CREEP_OUTPUT}>
            {CREEP_OUTPUT.split("\n").map((line, n) => (
              <pre key={n}>
                {line.startsWith("$ ") ? (
                  <>
                    <span className="t-mut">$</span>
                    {line.slice(1)}
                  </>
                ) : line.startsWith("✗") ? (
                  <span className="t-bad">{line}</span>
                ) : (
                  line
                )}
                {"\n"}
              </pre>
            ))}
          </Term>
          <DocLink href={`${DOCS}/rules/context-creep.md`}>
            How the context check works →
          </DocLink>
        </div>
      </div>
      <p className="mt-14 text-[15px] text-muted-foreground">
        Experimental:{" "}
        <a
          href={`${DOCS}/compiled-hooks.md`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-foreground"
        >
          compiled hooks
        </a>
        . You write a hook as a typed function, and testbud writes the exit
        codes for it.
      </p>
    </section>
  );
}
