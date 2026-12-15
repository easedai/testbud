/**
 * The site's visible copy passes the same Vale style as README.md and docs/
 * (`.vale.ini`, ai-tells): no error-level finding on any page.
 *
 * Vale reads JSX only through its comments, so this renders the pages to HTML
 * first (Vite's SSR loader, the real components) and lints the HTML. Command
 * output and code are not copy: Vale skips `<pre>` and `<code>`, and the
 * `[*.html]` section of `.vale.ini` skips the terminal cards (`.term`).
 * Every tab of the tests section is rendered, since only one shows at a time.
 * Warnings are judgement calls: printed as a count, never failing.
 *
 * ⚠️ IT RUNS SITE-SIDE ON PURPOSE (`pretest:browser`), like
 * `check-doc-paths.ts` beside it: the root CI filter skips the root suite on a
 * site-only diff, which is exactly the diff that changes this copy.
 *
 *   tsx scripts/check-copy.ts          # the gate
 *   tsx scripts/check-copy.ts --list   # print every finding, warnings too
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { valeBinary } from "../../scripts/check-prose.ts";

const SITE = fileURLToPath(new URL("..", import.meta.url));
const CONFIG = fileURLToPath(new URL("../../.vale.ini", import.meta.url));

interface Alert {
  readonly Check: string;
  readonly Severity: "error" | "warning" | "suggestion";
  readonly Line: number;
  readonly Message: string;
  readonly Match: string;
}

/** Render each page the site serves to a file in `dir`; returns the paths. */
async function renderPages(dir: string): Promise<readonly string[]> {
  // The demo reads `?repo=` from the URL while rendering; a server has none.
  Object.assign(globalThis, { window: { location: { search: "" } } });
  const server = await createServer({
    root: SITE,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });
  try {
    const load = (path: string) => server.ssrLoadModule(path);
    const { App } = await load("/src/App.tsx");
    const { TestsEvals } = await load(
      "/src/components/sections/TestsEvals.tsx",
    );
    const { ComparisonPage } = await load("/src/comparison/ComparisonPage.tsx");
    const { CheckPage } = await load("/src/checks/CheckPage.tsx");
    const { CHECKS } = await load("/src/checks/checks.ts");

    const home = renderToStaticMarkup(createElement(App));
    const tabs = (home.match(/role="tab"/g) ?? []).length;
    const pages: [string, ReactElement][] = [
      ["home", createElement(App)],
      ...Array.from(
        { length: Math.max(0, tabs - 1) },
        (_, i) =>
          [
            `tests-tab-${String(i + 1)}`,
            createElement(TestsEvals, { initialTab: i + 1 }),
          ] as [string, ReactElement],
      ),
      ["comparison", createElement(ComparisonPage)],
      ...Object.keys(CHECKS as Record<string, unknown>).map(
        (slug) =>
          [`check-${slug}`, createElement(CheckPage, { slug })] as [
            string,
            ReactElement,
          ],
      ),
    ];
    return pages.map(([name, element]) => {
      const file = join(dir, `${name}.html`);
      writeFileSync(
        file,
        `<html><body>${renderToStaticMarkup(element)}</body></html>`,
      );
      return file;
    });
  } finally {
    await server.close();
  }
}

function lint(files: readonly string[]): Record<string, readonly Alert[]> {
  const run = spawnSync(
    valeBinary(),
    [`--config=${CONFIG}`, "--output=JSON", ...files],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  // Vale exits 1 when it found errors and 2 when it could not run.
  if (run.status !== 0 && run.status !== 1) {
    throw new Error(
      `check-copy: vale failed (exit ${String(run.status)}): ${run.stderr}`,
    );
  }
  return JSON.parse(run.stdout || "{}") as Record<string, readonly Alert[]>;
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "site-copy-"));
  try {
    const files = await renderPages(dir);
    const byFile = lint(files);
    const name = (file: string) => file.slice(dir.length + 1);
    const all = Object.entries(byFile).flatMap(([file, alerts]) =>
      alerts.map((a) => ({ page: name(file), ...a })),
    );
    const errors = all.filter((a) => a.Severity === "error");
    const shown = process.argv.includes("--list") ? all : errors;
    for (const a of shown) {
      console.error(
        `${a.Severity === "error" ? "✗" : "⚠"} ${a.page}:${String(a.Line)} ${a.Check}: "${a.Match}". ${a.Message}`,
      );
    }
    if (errors.length > 0) {
      console.error(
        `✗ check-copy: ${String(errors.length)} prose errors in the site copy`,
      );
      process.exit(1);
    }
    console.log(
      `✓ check-copy: ${String(files.length)} pages, no prose errors (${String(all.length)} warnings; list them with --list)`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await main();
