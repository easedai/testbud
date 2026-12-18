/**
 * A run's skills, installed into its tree: each plugin dir a request names,
 * and nothing left behind when one of them cannot be installed.
 */
import { expect, it } from "vitest";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { makeTmpDir } from "./core/tmp-root.js";
import { installsOf } from "./eval-kit-tree.js";
import { evalKitMachine } from "./host/eval-kit-machine.io.js";

/** A plugin dir with one skill, `greet`. */
function greetPlugin(): string {
  const dir = makeTmpDir("kit-plugin");
  mkdirSync(join(dir, "skills", "greet"), { recursive: true });
  writeFileSync(
    join(dir, "skills", "greet", "SKILL.md"),
    "---\nname: greet\ndescription: Greets.\n---\nbody\n",
  );
  return dir;
}

const STUBS = { harness: "h", live: { installsStubs: true } };

it("removes a stubbed plugin it built when a later one cannot be installed", () => {
  const removed: (string | undefined)[] = [];
  const machine = {
    ...evalKitMachine,
    remove: (paths: readonly (string | undefined)[]) => {
      removed.push(...paths);
      evalKitMachine.remove(paths);
    },
  };
  const request = {
    prompt: "p",
    plugin: [greetPlugin(), join(makeTmpDir("kit-none"), "missing")],
    stubSkillBodies: true,
  };
  // Guards: a refused second plugin throws, and the first one's built package is not left on disk.
  expect(() => installsOf(machine, request, STUBS)).toThrow();
  const built = removed.find((p) => p !== undefined);
  expect(built !== undefined && !existsSync(built)).toBe(true);
});
