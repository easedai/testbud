import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import type { Plugin } from "vite";
import { docHref, isRelativeHref } from "./doc-links";

/** The agent doc's path in the repository, which its relative links are resolved from. */
const AGENT_DOC = "docs/for-agents.md";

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
    .filter(isRelativeHref);
  return [...new Set(hrefs)].reduce(
    (text, href) =>
      text.replaceAll(`](${href})`, `](${docHref(href, AGENT_DOC)})`),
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
