/** The repository on GitHub, where every file a doc links to can be read. */
export const REPO_BLOB = "https://github.com/zernie/testbud/blob/main/";
/** The same files as plain text, for a link an agent fetches. */
export const REPO_RAW =
  "https://raw.githubusercontent.com/zernie/testbud/main/";

/** A relative link is one that does not parse as a URL on its own and is not an anchor on the page. */
export function isRelativeHref(href: string): boolean {
  return !URL.canParse(href) && !href.startsWith("#");
}

/**
 * Where a link written in a repository doc points once the doc is served from the site, which does
 * not serve `docs/`: a relative link becomes the absolute GitHub URL of the file it names, resolved
 * from the doc's own path, and any other link is left alone. Shared by `llms.txt` and the guide
 * pages, so the two cannot disagree on what a relative link means.
 */
export function docHref(href: string, docPath: string): string {
  return isRelativeHref(href) ? new URL(href, REPO_BLOB + docPath).href : href;
}
