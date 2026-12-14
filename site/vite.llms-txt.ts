import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import type { Plugin } from "vite";

/** Where a relative link in the agent doc points once the doc is served from the site root. */
const DOCS_BASE = "https://github.com/zernie/testbud/blob/main/docs/";

/**
 * The agent doc served at `/llms.txt`, the site-root file AI tools look for. Its relative links
 * point into `docs/`, which the site does not serve, so each becomes an absolute GitHub link. The
 * hrefs are read by markdown-it, never matched by a pattern over the text.
 */
export function llmsTxt(markdown: string): string {
  const hrefs = new MarkdownIt()
    .parse(markdown, {})
    .flatMap((t) => t.children ?? [])
    .filter((c) => c.type === "link_open")
    .map((c) => String(c.attrGet("href") ?? ""))
    // A relative link is one that does not parse as a URL on its own.
    .filter((href) => !URL.canParse(href) && !href.startsWith("#"));
  return [...new Set(hrefs)].reduce(
    (text, href) =>
      text.replaceAll(`](${href})`, `](${new URL(href, DOCS_BASE).href})`),
    markdown,
  );
}

/** Emits `llms.txt` from docs/for-agents.md at build, so the site and the repo serve one text. */
export function llmsTxtPlugin(sourcePath: string): Plugin {
  return {
    name: "testbud-llms-txt",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "llms.txt",
        source: llmsTxt(readFileSync(sourcePath, "utf-8")),
      });
    },
  };
}
