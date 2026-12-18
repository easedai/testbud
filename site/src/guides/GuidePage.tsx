import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Footer } from "../components/Footer";

/**
 * The guide pages (`/guides/` and `/guides/<slug>/`). Unlike the check and comparison pages these
 * are NOT mounted in the browser: `site/scripts/guide-pages.ts` renders them to static markup at
 * build time, so the whole article is in the HTML a crawler fetches and the page runs no script.
 * They reuse the site's stylesheet, column width and footer, so they read as part of the site.
 *
 * Links are relative (`base`) to hold under Vite's `base: "./"`, whether the site is served at the
 * testbud.dev apex or under a github.io subpath.
 */

/** What the index lists for one guide, read from its frontmatter. */
export interface GuideSummary {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
}

function Shell({
  base,
  back,
  children,
}: {
  base: string;
  back: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <>
      <main className="mx-auto w-full max-w-2xl px-6 py-16 sm:py-24">
        <a
          href={back.href}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground no-underline transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {back.label}
        </a>
        {children}
      </main>
      <Footer base={base} />
    </>
  );
}

/** One guide: its body is the markdown rendered to HTML by the generator. */
export function GuideArticle({ bodyHtml }: { bodyHtml: string }) {
  return (
    <Shell base="../../" back={{ href: "../", label: "Guides" }}>
      <article
        className="guide-prose mt-8"
        dangerouslySetInnerHTML={{ __html: bodyHtml }}
      />
    </Shell>
  );
}

/** The `/guides/` index: one row per guide, its title and description. */
export function GuideIndex({ guides }: { guides: readonly GuideSummary[] }) {
  return (
    <Shell base="../" back={{ href: "../", label: "testbud" }}>
      <h1 className="mt-8 text-3xl font-bold tracking-tight sm:text-4xl">
        Guides
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
        Common Claude Code problems, each answered with the testbud command that
        checks it.
      </p>
      <ul className="mt-10">
        {guides.map((g) => (
          <li
            key={g.slug}
            className="border-t border-border/60 py-5 first:border-t-0"
          >
            <a
              href={`./${g.slug}/`}
              className="text-base font-medium text-accent hover:underline"
            >
              {g.title}
            </a>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {g.description}
            </p>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
