/**
 * The skill ids a repository's skills fire under, read from disk for every
 * harness it declares: the plugin load the scan uses, the manifest name a
 * harness may namespace a skill with, and the adapter's spelling.
 */
import { join } from "node:path";

import type { HarnessAdapter } from "./core/adapter.js";
import type { FileView } from "./core/file-view.js";
import type { PluginLayout } from "./core/layout.js";
import {
  mergeSkillIds,
  skillIdsOf,
  type SkillIdList,
} from "./core/skill-ids.js";
import { loadPlugin } from "./plugin-loader.js";

/**
 * The plugin manifest's `name` — the namespace a harness may prefix onto a skill
 * id. Read through the LAYOUT's path and codec, never a harness literal, so a
 * TOML-manifest harness is read with its own parser. `null` when there is no
 * manifest, it does not parse, or it names nothing.
 */
export function pluginManifestName(
  view: FileView,
  layout: Pick<PluginLayout, "manifestPath" | "settings">,
): string | null {
  const got = view.read(join(view.root, layout.manifestPath));
  if (got.kind !== "text") return null;
  try {
    const name = layout.settings.parse(got.text)["name"];
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

/** One harness to read, with its declared extra surface roots. */
export interface SkillIdHarness {
  readonly adapter: HarnessAdapter;
  readonly roots: readonly string[];
}

/** Every harness's skill ids, merged; unlisted when no harness is given. */
export function projectSkillIds(
  view: FileView,
  harnesses: readonly SkillIdHarness[],
): SkillIdList {
  return mergeSkillIds(
    harnesses.map(({ adapter, roots }) => {
      const loaded = loadPlugin(view, adapter.layout, undefined, roots);
      return skillIdsOf({
        harness: adapter.name,
        layout: adapter.layout,
        spell: adapter.dialect.experimental_skillId,
        files: loaded.files,
        ...(loaded.projectOnly ? { projectOnly: loaded.projectOnly } : {}),
        pluginName: pluginManifestName(view, adapter.layout),
      });
    }),
  );
}
