/**
 * The skill ids Codex fires under, read from a repository on disk the way
 * `generate types` reads it: the bare directory name, since a Codex run's
 * skill activation is the read of `<dir>/SKILL.md` and carries no namespace.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { codexAdapter } from "./adapter.js";
import { cleanupTmpDir, makeTmpDir } from "../../core/test-utils.js";
import { diskView } from "../../host/disk-view.io.js";
import { projectSkillIds } from "../../skill-ids.js";

const roots: string[] = [];
afterAll(() => {
  roots.forEach(cleanupTmpDir);
});

const repo = (files: Readonly<Record<string, string>>): string => {
  const root = makeTmpDir("skill-ids-codex");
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
  projectSkillIds(diskView(root), [{ adapter: codexAdapter, roots: [] }]);

describe("Codex skill ids", () => {
  it("spells a skill by its bare directory name, grouped or not", () => {
    const root = repo({
      ".agents/skills/greet/SKILL.md": skill("greet"),
      ".agents/skills/group/wave/SKILL.md": skill("wave"),
    });
    // Guards: the id must equal the directory a run's SKILL.md read names.
    expect(idsIn(root)).toEqual({ kind: "listed", ids: ["greet", "wave"] });
  });

  it("leaves out a skill Codex fails to parse", () => {
    const root = repo({
      ".agents/skills/ok/SKILL.md": skill("ok"),
      ".agents/skills/broken/SKILL.md": "---\nname: [x\n---\nbody\n",
    });
    expect(idsIn(root)).toEqual({ kind: "listed", ids: ["ok"] });
  });

  it("lists nothing for a repository with no skills", () => {
    expect(idsIn(repo({ "AGENTS.md": "# hi\n" }))).toEqual({
      kind: "listed",
      ids: [],
    });
  });
});
