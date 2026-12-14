import MarkdownIt from "markdown-it";
import { describe, expect, it } from "vitest";
import { llmsTxt } from "./vite.llms-txt";
// Through Vite, not node:fs: the site's config swaps node:fs for the in-browser shim.
import agentDoc from "../docs/for-agents.md?raw";

describe("llmsTxt", () => {
  it("points a relative docs link at GitHub and leaves absolute links alone", () => {
    const md = "[a](cli.md#exit-codes) [b](https://testbud.dev/x) [c](#here)";
    // Guards: a relative link in the agent doc resolves once served from the site root.
    expect(llmsTxt(md)).toBe(
      "[a](https://github.com/zernie/testbud/blob/main/docs/cli.md#exit-codes) [b](https://testbud.dev/x) [c](#here)",
    );
  });

  it("leaves no relative link in the served agent doc", () => {
    // Guards: a link added to docs/for-agents.md that llms.txt would serve broken.
    const hrefs = new MarkdownIt()
      .parse(llmsTxt(agentDoc), {})
      .flatMap((t) => t.children ?? [])
      .filter((c) => c.type === "link_open")
      .map((c) => String(c.attrGet("href") ?? ""));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => !URL.canParse(h) && !h.startsWith("#"))).toEqual(
      [],
    );
  });
});
