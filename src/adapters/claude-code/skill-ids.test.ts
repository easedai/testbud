/**
 * The skill ids Claude Code fires under, read from a repository on disk the way
 * `generate types` reads it: a plugin skill as `<plugin>:<dir>`, a project
 * skill (`.claude/skills/`) as its bare directory name.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { claudeCodeAdapter } from "./adapter.js";
import { claudeCodeDialect } from "./dialect.js";
import { cleanupTmpDir, makeTmpDir } from "../../core/test-utils.js";
import { diskView } from "../../host/disk-view.io.js";
import { projectSkillIds } from "../../skill-ids.js";

const roots: string[] = [];
afterAll(() => {
  roots.forEach(cleanupTmpDir);
});

const repo = (files: Readonly<Record<string, string>>): string => {
  const root = makeTmpDir("skill-ids-cc");
  roots.push(root);
  Object.entries(files).forEach(([rel, text]) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  });
  return root;
};

const skill = (name: string): string =>
  `---\nname: ${name}\ndescription: Use when testing ${name}.\n---\nbody\n`;

const idsIn = (root: string) =>
  projectSkillIds(diskView(root), [{ adapter: claudeCodeAdapter, roots: [] }]);

describe("Claude Code skill ids", () => {
  it("spells a plugin skill <plugin>:<skill> and a project skill bare", () => {
    const root = repo({
      ".claude-plugin/plugin.json": JSON.stringify({ name: "my-plugin" }),
      "skills/greet/SKILL.md": skill("greet"),
      ".claude/skills/local/SKILL.md": skill("local"),
    });
    // Guards: the id must equal what a run's Skill activation reports, or a
    // correct `check.skill` literal is refused at edit time.
    expect(idsIn(root)).toEqual({
      kind: "listed",
      ids: ["local", "my-plugin:greet"],
    });
  });

  it("spells a skill by its directory, as the session listing names it", () => {
    const root = repo({
      ".claude-plugin/plugin.json": JSON.stringify({ name: "p" }),
      "skills/dir-name/SKILL.md": skill("other-name"),
    });
    expect(idsIn(root)).toEqual({ kind: "listed", ids: ["p:dir-name"] });
  });

  it("leaves out a skill whose frontmatter does not parse", () => {
    const root = repo({
      ".claude/skills/ok/SKILL.md": skill("ok"),
      ".claude/skills/broken/SKILL.md": "---\nname: [x\n---\nbody\n",
    });
    expect(idsIn(root)).toEqual({ kind: "listed", ids: ["ok"] });
  });

  it("lists nothing for a repository with no skills", () => {
    expect(idsIn(repo({ "CLAUDE.md": "# hi\n" }))).toEqual({
      kind: "listed",
      ids: [],
    });
  });

  it("models the spelling on the dialect, so a third-party adapter can too", () => {
    expect(typeof claudeCodeDialect.experimental_skillId).toBe("function");
  });
});
