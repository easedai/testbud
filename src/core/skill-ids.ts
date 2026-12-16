/**
 * The skill ids a repository's skills fire under — the list `generate types`
 * writes so a literal skill id in an eval is checked as it is typed.
 *
 * The domain decides WHICH skills (the session's skills folder, read by
 * {@link sessionSkills}, the same read the always-loaded listing makes) and in
 * WHICH scope each is handed over (shipped by the plugin, or read only by the
 * project). How a fired skill is SPELLED is the adapter's
 * (`HarnessDialect.experimental_skillId`): Claude Code namespaces a plugin's
 * skill, Codex does not, and the core names neither.
 */
import { sessionSkills } from "./always-loaded.js";
import type { HarnessDialect } from "./dialect.js";
import type { PluginLayout } from "./layout.js";
import type { ListedSkill } from "./skill-listing.js";

/**
 * The ids, or why there is no list. Two facts kept apart: "this repository has
 * no skills" is an empty list, "the ids could not be read" is no list at all,
 * and only the first may narrow a type.
 */
export type SkillIdList =
  | { readonly kind: "listed"; readonly ids: readonly string[] }
  | { readonly kind: "unlisted"; readonly why: string };

/** One harness's read of a loaded repository. */
export interface SkillIdRead {
  /** The harness name, for the reason when it spells nothing. */
  readonly harness: string;
  readonly layout: Pick<
    PluginLayout,
    "surfaces" | "userSurfaceRoot" | "skillDiscovery"
  >;
  /** The adapter's spelling; absent when it does not model one. */
  readonly spell: HarnessDialect["experimental_skillId"];
  /** The loaded file map, materialized keys. */
  readonly files: Readonly<Record<string, string>>;
  /** The keys only the project scope reads. */
  readonly projectOnly?: readonly string[];
  /** The plugin manifest's name, or null when there is none. */
  readonly pluginName: string | null;
}

/**
 * The skills in the loaded map: under the session's skills folder, and under
 * the plugin's own skills folder, where the loader leaves a plugin's skills
 * when the project scope has skills of its own (both scopes load, so both are
 * read). The same file is read once.
 */
function readSkills(read: SkillIdRead): readonly ListedSkill[] {
  const { surfaces, skillDiscovery } = read.layout;
  const pluginHome = {
    surfaces,
    ...(skillDiscovery === undefined ? {} : { skillDiscovery }),
  };
  const all = [
    ...sessionSkills(read.layout, read.files),
    ...sessionSkills(pluginHome, read.files),
  ];
  return all.filter((s, i) => all.findIndex((t) => t.path === s.path) === i);
}

/** One fixed locale, so every machine writes the same order (the committed file is compared byte for byte). */
const byCodeUnit = (a: string, b: string): number =>
  a.localeCompare(b, "en", { sensitivity: "variant" });

/** Every skill id one harness would fire, sorted, or why it cannot say. */
export function skillIdsOf(read: SkillIdRead): SkillIdList {
  const spell = read.spell;
  if (spell === undefined) {
    return {
      kind: "unlisted",
      why: `the ${read.harness} adapter does not model how a fired skill is named`,
    };
  }
  const projectOnly = new Set(read.projectOnly ?? []);
  const ids = readSkills(read).flatMap((skill) => {
    const id = spell(
      skill,
      projectOnly.has(skill.path) ? null : read.pluginName,
    );
    return id === null ? [] : [id];
  });
  return { kind: "listed", ids: [...new Set(ids)].sort(byCodeUnit) };
}

/** The union of every harness's ids; unlisted when any one is, or none was read. */
export function mergeSkillIds(lists: readonly SkillIdList[]): SkillIdList {
  if (lists.length === 0) {
    return { kind: "unlisted", why: "no harness was detected" };
  }
  const unlisted = lists.find((l) => l.kind === "unlisted");
  if (unlisted !== undefined) return unlisted;
  const ids = lists.flatMap((l) => (l.kind === "listed" ? l.ids : []));
  return { kind: "listed", ids: [...new Set(ids)].sort(byCodeUnit) };
}
