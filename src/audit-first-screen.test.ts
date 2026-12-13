/**
 * The first screen of a plain `audit` (`src/audit-first-screen.ts`): what is
 * held here is that it leaves nothing behind silently. Every alert the scan
 * raised (a loader warning, an over-budget instruction file) is a line of it
 * (R4), and the footer counts the fixes it does not show and names where they
 * are (R5). Which fixes it picks is `audit-fix-first.test.ts`.
 */
import { expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { formatFirstScreen } from "./audit-first-screen.js";
import { fixFirst, fixSlots } from "./audit-fix-first.js";
import { buildAuditReport } from "./audit-report.js";
import { auditScore } from "./audit-score.js";
import { applyRules, gradedView } from "./core/apply-rules.js";
import { defaultSeverities } from "./core/rule.js";
import { diskView } from "./host/disk-view.io.js";
import { ruleResolver } from "./overrides.js";
import { RULES, RULE_GROUPS } from "./rules/index.js";
import { auditAlerts, scanPlugin } from "./scan.js";
import { FINDINGS, reportWith } from "./score-fixtures.test-support.js";
import { sharedSuite } from "./testing/harnesses.test-support.js";

/**
 * R4: an alert is never left to `--verbose`. A real scan of a directory whose
 * instruction file is over the harness's budget and which declares an MCP
 * config (a loader warning on every harness).
 */
sharedSuite("the first screen keeps every alert", (adapter) => {
  it("a loader warning and an over-budget instruction file both print", () => {
    const { layout, dialect } = adapter;
    const dir = mkdtempSync(join(tmpdir(), "testbud-first-screen-"));
    try {
      const write = (rel: string, text: string): void => {
        mkdirSync(dirname(join(dir, rel)), { recursive: true });
        writeFileSync(join(dir, rel), text);
      };
      write(layout.instructionFile, `# Rules\n${"word ".repeat(30_000)}`);
      const toml = layout.mcpConfigFile.endsWith(".toml");
      write(layout.mcpConfigFile, toml ? "" : "{}");
      const scan = applyRules(
        RULES,
        RULE_GROUPS,
        ruleResolver(defaultSeverities(RULES)),
        scanPlugin(diskView(dir), layout, dialect),
      );
      const out = formatFirstScreen({
        name: "repo",
        report: buildAuditReport(scan, {
          harness: layout.name,
          testbudVersion: "0.0.0-test",
        }),
        scan: gradedView(scan),
        alerts: auditAlerts(scan),
        fullReport: null,
      });
      // The fixture is what it claims: a warning and a budget overrun.
      expect(scan.warnings.length).toBeGreaterThan(0);
      const over = scan.instructionWeight?.overBy ?? 0;
      expect(over).toBeGreaterThan(0);
      // Guards: a loader warning only `--verbose` prints (R4).
      for (const w of scan.warnings) expect(out).toContain(w);
      // Guards: the over-budget figure only `--verbose` prints (R4).
      expect(out).toContain(over.toLocaleString("en-US"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("the footer counts the fixes left out and names where they are", () => {
  const r = reportWith([
    FINDINGS["trifecta-unit"](1),
    FINDINGS["dead-tool"](1),
    FINDINGS.overlap(1),
    FINDINGS["missing-hook"](1),
  ]);
  const score = auditScore(r);
  const { more } = fixFirst(fixSlots(r, score));
  expect(more).toBeGreaterThan(0);
  const out = formatFirstScreen({
    name: "repo",
    report: {
      score,
      inventory: {
        skills: 1,
        agents: 1,
        hooks: 1,
        commands: 0,
        mcp: false,
        untested: 0,
      },
    },
    scan: r,
    alerts: [],
    fullReport: "out/report.html",
  });
  // Guards: the footer is the only place the rest is counted and found (R5).
  expect(out).toContain(`+${String(more)}`);
  expect(out).toContain("out/report.html");
});

it("the Coverage row never invents a denominator and never reads as failing", () => {
  // Two untested surfaces, but nothing an eval could reach: no `X of T` holds.
  const r = {
    ...reportWith([]),
    evaluable: 0,
    untested: 2,
    untestedHarness: 2,
  };
  const out = formatFirstScreen({
    name: "repo",
    report: {
      score: auditScore(r),
      inventory: {
        skills: 2,
        agents: 0,
        hooks: 0,
        commands: 0,
        mcp: false,
        untested: 2,
      },
    },
    scan: r,
    alerts: [],
    fullReport: null,
  });
  const row = out.split("\n").find((l) => l.trimStart().startsWith("Coverage"));
  // Guards: a zero denominator printed as "0 of 0 tested" over a real gap.
  expect(row).not.toMatch(/ of 0\b/);
  // Guards: an advisory row drawn with a failing glyph (owner decision 3).
  expect(row).toContain("○");
  expect(row).not.toMatch(/[✗⚠]/);
});

it("the Coverage row keeps the placement-only caveat when no run is on record", () => {
  const base = {
    ...reportWith([]),
    evaluable: 2,
    untested: 0,
    untestedHarness: 0,
  };
  const row = (scan: typeof base & { coverageEvidence?: unknown }) =>
    formatFirstScreen({
      name: "repo",
      report: {
        score: auditScore(scan),
        inventory: {
          skills: 2,
          agents: 0,
          hooks: 0,
          commands: 0,
          mcp: false,
          untested: 0,
        },
      },
      scan,
      alerts: [],
      fullReport: null,
    })
      .split("\n")
      .find((l) => l.trimStart().startsWith("Coverage"));
  const placed = {
    ...base,
    coverageEvidence: { executed: 0, colocated: 2, configured: 0 },
  };
  const ran = {
    ...base,
    coverageEvidence: { executed: 1, colocated: 1, configured: 0 },
  };
  // Guards: coverage by file placement alone reading as plain "tested" (Codex on #1209).
  expect(row(placed)).toMatch(/placement only/);
  // Guards: the caveat printed once any run exists, as the Tested ring stays quiet then.
  expect(row(ran)).not.toMatch(/placement only/);
});
