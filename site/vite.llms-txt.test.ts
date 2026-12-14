import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import { describe, expect, it } from "vitest";
import { llmsTxt } from "./vite.llms-txt";

describe("llmsTxt", () => {
  it("points a relative docs link at GitHub and leaves absolute links alone", () => {
    const md = "[a](cli.md#exit-codes) [b](https://testbud.dev/x) [c](#here)";
    // Guards: a relative link in the agent doc resolves once served from the site root.
    expect(llmsTxt(md)).toBe(
      "[a](https://github.com/zernie/testbud/blob/main/docs/cli.md#exit-codes) [b](https://testbud.dev/x) [c](#here)",
    );
  });

  it("leaves no relative link in the served agent doc", () => {
    const doc = readFileSync(
      new URL("../docs/for-agents.md", import.meta.url),
      "utf-8",
    );
    // Guards: a link added to docs/for-agents.md that llms.txt would serve broken.
    const hrefs = new MarkdownIt()
      .parse(llmsTxt(doc), {})
      .flatMap((t) => t.children ?? [])
      .filter((c) => c.type === "link_open")
      .map((c) => String(c.attrGet("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => !URL.canParse(h) && !h.startsWith("#"))).toEqual(
      [],
    );
  });
});
