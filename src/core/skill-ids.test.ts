/**
 * Skill-id suite (vitest, unit tier, nothing spawned).
 *
 * Harness-agnostic: a fake layout and a fake spelling, so what is proven here
 * is the DOMAIN's part — which skills are read, which scope each is handed in
 * with, and how the per-harness lists merge. Each adapter's own suite proves
 * its spelling against real file shapes.
 */
import { describe, expect, it } from "vitest";

import type { ListedSkill } from "./skill-listing.js";
import {
  mergeSkillIds,
  skillIdsOf,
  type SkillIdList,
  type SkillIdRead,
} from "./skill-ids.js";

const md = (name: string): string =>
  `---\nname: ${name}\ndescription: Use when testing ${name}.\n---\nbody\n`;

/** A spelling that writes the scope out, so the test sees what was handed in. */
const spell = (skill: ListedSkill, plugin: string | null): string | null => {
  if (skill.frontmatter === null) return null;
  return plugin === null ? skill.dirName : `${plugin}/${skill.dirName}`;
};

const read = (over: Partial<SkillIdRead>): SkillIdRead => ({
  harness: "fake",
  layout: { surfaces: { skill: "skills" }, userSurfaceRoot: ".fake" },
  spell,
  files: {},
  pluginName: null,
  ...over,
});

describe("skillIdsOf", () => {
  it("spells each skill the harness loads through the adapter", () => {
    const got = skillIdsOf(
      read({
        files: {
          ".fake/skills/greet/SKILL.md": md("greet"),
          ".fake/skills/wave/SKILL.md": md("wave"),
        },
        pluginName: "demo",
      }),
    );
    // Guards: the id is the adapter's spelling, plugin namespace included.
    expect(got).toEqual({ kind: "listed", ids: ["demo/greet", "demo/wave"] });
  });

  it("hands a project-only skill in without the plugin name", () => {
    const got = skillIdsOf(
      read({
        files: {
          ".fake/skills/greet/SKILL.md": md("greet"),
          ".fake/skills/local/SKILL.md": md("local"),
        },
        projectOnly: [".fake/skills/local/SKILL.md"],
        pluginName: "demo",
      }),
    );
    // Guards: a skill no plugin install ships loads in the project scope, so
    // it must not be spelled under the plugin's namespace.
    expect(got).toEqual({ kind: "listed", ids: ["demo/greet", "local"] });
  });

  it("reads a plugin's skills the loader left in the plugin's own folder", () => {
    const got = skillIdsOf(
      read({
        files: {
          "skills/greet/SKILL.md": md("greet"),
          ".fake/skills/local/SKILL.md": md("local"),
        },
        projectOnly: [".fake/skills/local/SKILL.md"],
        pluginName: "demo",
      }),
    );
    // Guards: with project skills present the loader keeps plugin skills at
    // their own path; reading only the session folder dropped them.
    expect(got).toEqual({ kind: "listed", ids: ["demo/greet", "local"] });
  });
});

describe("skillIdsOf: what is left out", () => {
  it("leaves out a skill the adapter says the harness does not load", () => {
    const got = skillIdsOf(
      read({
        files: {
          ".fake/skills/ok/SKILL.md": md("ok"),
          ".fake/skills/broken/SKILL.md": "---\nname: [unclosed\n---\nbody\n",
        },
      }),
    );
    // Guards: a skill that never registers can never fire, so listing it
    // would let a typo-free id through that no run can match.
    expect(got).toEqual({ kind: "listed", ids: ["ok"] });
  });

  it("lists nothing, not an error, when the repository has no skills", () => {
    expect(skillIdsOf(read({ files: { "README.md": "# hi\n" } }))).toEqual({
      kind: "listed",
      ids: [],
    });
  });

  it("says the ids are not modelled when the adapter gives no spelling", () => {
    const got = skillIdsOf(
      read({
        spell: undefined,
        files: { ".fake/skills/greet/SKILL.md": md("greet") },
      }),
    );
    // Guards: "this harness cannot spell a fired skill" must never read as
    // "this repository has no skills" (make-the-distinction-a-type).
    expect(got.kind).toBe("unlisted");
    expect(got.kind === "unlisted" && got.why).toContain("fake");
  });
});

describe("mergeSkillIds", () => {
  const listed = (ids: readonly string[]): SkillIdList => ({
    kind: "listed",
    ids,
  });

  it("unions the harnesses' lists once each, sorted", () => {
    expect(mergeSkillIds([listed(["b", "a"]), listed(["a", "c"])])).toEqual(
      listed(["a", "b", "c"]),
    );
  });

  it("is unlisted when any harness's list is", () => {
    const got = mergeSkillIds([
      listed(["a"]),
      { kind: "unlisted", why: "x is not modelled" },
    ]);
    // Guards: a partial union narrowed as if whole would refuse the other
    // harness's real ids at edit time.
    expect(got).toEqual({ kind: "unlisted", why: "x is not modelled" });
  });

  it("is unlisted with a reason when there is no harness at all", () => {
    expect(mergeSkillIds([]).kind).toBe("unlisted");
  });
});
