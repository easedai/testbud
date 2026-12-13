/**
 * What the Wiring all-clear may claim: the kinds of named reference its checks
 * resolve, derived from the checks themselves so the sentence never names a
 * reference no check reads (a prose path, an npm script).
 */
import {
  PRINTED_GRADED_RINGS,
  ringDeductions,
  type DeductionId,
} from "./score-core.js";

/**
 * The kind of named reference each check resolves, or `null` for a check that
 * resolves none. Exhaustive, so a new check decides what the all-clear may
 * claim for it: the Wiring all-clear names only these, never a prose path or
 * an npm script, which no Wiring check reads.
 */
const REFERENCE_KIND: { readonly [K in DeductionId]: string | null } = {
  "trifecta-unit": null,
  "trifecta-session": null,
  "missing-hook": "hook",
  "hook-event": "hook",
  "hook-block": null,
  "dead-matcher": "hook",
  import: "@-import",
  "skill-ref": "skill reference",
  "no-description": null,
  overlap: null,
  "dead-tool": "tool name",
  "disallowed-typo": "tool name",
  "allowed-tools-typo": "tool name",
  frontmatter: null,
  "frontmatter-value": null,
  "mcp-server": "MCP server",
  "mcp-hook": "MCP server",
  fence: null,
  "plugin-layout": null,
  unclaimed: null,
};

/** The kinds of named reference the Wiring rings resolved on this scan, deduplicated. */
export function wiringChecked(
  scan: Parameters<typeof ringDeductions>[0],
): readonly string[] {
  const rings = ringDeductions(scan);
  const keys = PRINTED_GRADED_RINGS.find((r) => r.label === "Wiring")?.keys;
  const kinds = (keys ?? []).flatMap((k) =>
    rings[k].map((d) => REFERENCE_KIND[d.id]),
  );
  return [...new Set(kinds.filter((k): k is string => k !== null))];
}

/**
 * The Wiring all-clear: `every a, b and c it names resolves`, plus the skill
 * trigger only when `triggered` (a skill was read and its ring scored).
 */
export function wiringResolved(
  scan: Parameters<typeof ringDeductions>[0],
  triggered: boolean,
): string {
  const resolved = `every ${andList(wiringChecked(scan))} it names resolves`;
  return triggered ? `${resolved}, and its skills can trigger` : resolved;
}

/** `a, b and c`. */
function andList(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length < 2
    ? last
    : `${items.slice(0, -1).join(", ")} and ${last}`;
}
