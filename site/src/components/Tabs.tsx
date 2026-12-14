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
  /** A short visible mark beside the label, e.g. "partial". */
  readonly mark?: string;
}

export function Tabs({
  id,
  tabs,
  children,
}: {
  id: string;
  tabs: readonly Tab[];
  children: (active: number) => ReactNode;
}) {
  const [active, setActive] = useState(0);
  return (
    <div>
      <div
        role="tablist"
        className="mb-6 flex flex-wrap gap-1 border-b border-border/60"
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
            className={`-mb-px rounded-t-md border border-b-0 px-3 py-2 font-mono text-[13px] transition-colors ${
              i === active
                ? "border-border/60 bg-card text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.mark ? (
              <span className="ml-1.5 text-[11px] text-muted-foreground">
                {tab.mark}
              </span>
            ) : null}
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
