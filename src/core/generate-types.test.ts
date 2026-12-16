/**
 * generate-types skill-id suite (vitest, unit tier, nothing spawned).
 *
 * The `Register` block is checked by compiling it with the TypeScript compiler
 * beside a stand-in `testbud/eval` package, because its whole risk is a module
 * declaration that type-checks alone and breaks what it sits beside: written at
 * the top level of a script file, `declare module "testbud/eval"` DECLARES that
 * module rather than augmenting it, and every real export of it disappears.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

import { generateTypes } from "./generate-types.js";
import type { SkillIdList } from "./skill-ids.js";

const dirs: string[] = [];
afterAll(() => {
  dirs.forEach((d) => {
    rmSync(d, { recursive: true, force: true });
  });
});

const scratch = (): string => {
  const d = mkdtempSync(join(tmpdir(), "testbud-gen-types-"));
  dirs.push(d);
  return d;
};

const dtsFor = (skills: SkillIdList): string =>
  generateTypes({ basePath: scratch(), skills }).dts;

/** tsc's messages for `generated` + `consumer`, beside a stand-in package. */
function diagnostics(generated: string, consumer: string): readonly string[] {
  const dir = scratch();
  const pkg = join(dir, "node_modules", "testbud");
  mkdirSync(join(pkg, "dist"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "testbud",
      exports: { "./eval": { types: "./dist/eval.d.ts" } },
    }),
  );
  writeFileSync(
    join(pkg, "dist", "eval.d.ts"),
    "export declare function realExport(): number;\n",
  );
  writeFileSync(join(dir, "generated.d.ts"), generated);
  writeFileSync(join(dir, "use.ts"), consumer);
  const program = ts.createProgram(
    [join(dir, "generated.d.ts"), join(dir, "use.ts")],
    {
      strict: true,
      noEmit: true,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      types: [],
    },
  );
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
}

const listed = (ids: readonly string[]): SkillIdList => ({
  kind: "listed",
  ids,
});

describe("generateTypes: skill ids", () => {
  it("narrows Register's skills to the listed ids", () => {
    const errors = diagnostics(
      dtsFor(listed(["my-plugin:greet", "local"])),
      [
        `import type { Register } from "testbud/eval";`,
        `export const a: Register["skills"] = "my-plugin:greet";`,
        `export const b: Register["skills"] = "local";`,
        `// @ts-expect-error not a listed id`,
        `export const c: Register["skills"] = "my-plugin:greeet";`,
      ].join("\n"),
    );
    // Guards: the emitted list is what a literal skill id is held to.
    expect(errors).toEqual([]);
  });

  it("keeps every real export of testbud/eval beside the augmentation", () => {
    const errors = diagnostics(
      dtsFor(listed(["my-plugin:greet"])),
      `import { realExport } from "testbud/eval";\nexport const n: number = realExport();\n`,
    );
    // Guards: a top-level `declare module` in a script file replaces the real
    // module, so every eval import in the project would stop compiling.
    expect(errors).toEqual([]);
  });

  it("compiles with no testbud package installed at all", () => {
    expect(diagnostics(dtsFor(listed(["a"])), "export {};\n")).toEqual([]);
  });

  it("writes an empty list as no id at all, not as any string", () => {
    const errors = diagnostics(
      dtsFor(listed([])),
      [
        `import type { Register } from "testbud/eval";`,
        `// @ts-expect-error no skill can fire in this repository`,
        `export const a: Register["skills"] = "anything";`,
      ].join("\n"),
    );
    expect(errors).toEqual([]);
  });

  it("emits no Register when the ids could not be listed", () => {
    const dts = dtsFor({ kind: "unlisted", why: "no harness detected" });
    // Guards: an unknown list must leave `SkillId` at its `string` fallback,
    // never narrow it to a guess.
    expect(dts).not.toContain("Register");
    expect(
      diagnostics(
        dts,
        `import { realExport } from "testbud/eval";\nexport const n: number = realExport();\n`,
      ),
    ).toEqual([]);
  });
});
