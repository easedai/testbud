const REPO = "https://github.com/zernie/testbud";

const LINK =
  "whitespace-nowrap text-muted-foreground no-underline hover:text-foreground";

/**
 * The site footer. `base` is the relative path from the page to the site root ("./" on the landing,
 * "../../" on a guide), so the site's own links hold under Vite's `base: "./"` on every page.
 */
export function Footer({ base = "./" }: { base?: string }) {
  return (
    <footer className="mx-auto flex w-full max-w-[1180px] flex-wrap justify-between gap-2.5 border-t border-border px-6 pb-10 pt-7 text-[13px] text-muted-foreground">
      <span>testbud · MIT</span>
      <span className="flex flex-wrap gap-x-4 gap-y-1.5">
        <a
          href={`${REPO}/blob/main/examples/evals/repo-root.eval.ts`}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK}
        >
          How we got 7 of 10
        </a>
        <a
          href={`${REPO}/blob/main/docs/README.md`}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK}
        >
          Docs
        </a>
        <a
          href={REPO}
          target="_blank"
          rel="noopener noreferrer"
          className={LINK}
        >
          GitHub
        </a>
        <a
          href="https://www.npmjs.com/package/testbud"
          target="_blank"
          rel="noopener noreferrer"
          className={LINK}
        >
          npm
        </a>
        <a href={`${base}guides/`} className={LINK}>
          Guides
        </a>
        <a href={`${base}comparison/`} className={LINK}>
          Compare
        </a>
      </span>
    </footer>
  );
}
