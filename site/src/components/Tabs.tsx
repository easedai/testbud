import { useState, type ReactNode } from "react";

/**
 * A tiny hand-rolled tab row whose ONE selection drives whatever the caller
 * renders below it (the Tests and Evals panes swap together, so the panel is
 * the caller's, not one code block).
 *
 * Hand-rolled on purpose, not @radix-ui/react-tabs: this repo has zero Radix
 * dependencies, and a few static panels need nothing a plain `useState` +
 * `role="tablist"` doesn't already give. Keeps the accessibility contract
 * (`role`, `aria-selected`, `aria-controls`) without the dependency.
 */
export interface Tab {
  readonly label: string;
}

export function Tabs({
  id,
  tabs,
  children,
  initial = 0,
}: {
  id: string;
  tabs: readonly Tab[];
  children: (active: number) => ReactNode;
  /** The tab shown first; the site's copy check renders each one. */
  initial?: number;
}) {
  const [active, setActive] = useState(initial);
  return (
    <div>
      <div
        role="tablist"
        className="mb-8 inline-flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1"
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.label}
            role="tab"
            type="button"
            id={`${id}-tab-${String(i)}`}
            aria-selected={i === active}
            aria-controls={`${id}-panel`}
            onClick={() => setActive(i)}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
              i === active
                ? "bg-white text-foreground shadow-sm ring-1 ring-black/5"
                : "text-zinc-500 hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${String(active)}`}
      >
        {children(active)}
      </div>
    </div>
  );
}
