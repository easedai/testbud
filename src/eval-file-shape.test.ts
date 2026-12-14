/**
 * Corpus gate: every `*.eval.*` file in this repository is a DESCRIPTION.
 *
 * 🔴 STATIC ONLY — nothing here imports or runs an eval file. That import is the
 * defect under repair; the property is checked from the parsed source instead,
 * with TypeScript's own parser rather than a regex, because "is this `await` at
 * the top level or inside a function?" is a question about the syntax tree and a
 * regex has no way to ask it.
 *
 * Three properties, and each would have FAILED on every one of these files
 * before this change:
 *
 *   1. no `await` in the module body — the five paid runners all return
 *      promises, so a module that awaits nothing cannot have run one;
 *   2. no import of a paid runner at all — after the migration the paid subpath
 *      is not part of an eval file's vocabulary;
 *   3. a `defineEval(…)` default export declaring EXACTLY ONE measurement, in
 *      either spelling: `defineEval(measure.triggerRate({…}), { assert })` or
 *      the object form `defineEval({ measureTriggerRate: {…}, assert })`.
 *
 * None is the whole property alone. (1) without (2) would pass a file that
 * called a runner and dropped the promise; (2) without (1) would pass a file
 * that awaited some other expensive thing; and (3) catches a typo'd kind —
 * `measure.triggerRat(…)` or `measureTrigerRate:` — at test time rather than
 * at the moment somebody is trying to spend money.
 */
import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { globSync } from "glob";
import ts from "typescript";

import { EVAL_KINDS, type EvalKind } from "./eval-define.js";
import { MEASURE_NAMES } from "./eval-measure.js";

/** The runners that spend. An eval file must not name any of them. */
const PAID = [
  "runEval",
  "measureTriggerRate",
  "measureSelectionMatrix",
  "judge",
] as const;

function parse(file: string, src: string): ts.SourceFile {
  return ts.createSourceFile(file, src, ts.ScriptTarget.ES2022, true);
}

/** `await` reached without crossing into a function body. Pure, exported shape. */
export function topLevelAwaits(sf: ts.SourceFile): string[] {
  const found: string[] = [];
  const walk = (n: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(n) ||
      ts.isFunctionExpression(n) ||
      ts.isArrowFunction(n) ||
      ts.isMethodDeclaration(n) ||
      ts.isClassDeclaration(n)
    )
      return; // a promise created in there is created when IT is called
    if (ts.isAwaitExpression(n))
      found.push(n.getText().split("\n")[0]?.slice(0, 60) ?? "");
    ts.forEachChild(n, walk);
  };
  ts.forEachChild(sf, walk);
  return found;
}

/** The import specifiers of a module, as `[imported, local]` pairs. Pure. */
function importPairs(sf: ts.SourceFile): (readonly [string, string])[] {
  return sf.statements.flatMap((s) => {
    const b = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : null;
    return b && ts.isNamedImports(b)
      ? b.elements.map(
          (e) => [e.propertyName?.text ?? e.name.text, e.name.text] as const,
        )
      : [];
  });
}

/** Names imported from anywhere, as written. Pure. */
export function importedNames(sf: ts.SourceFile): string[] {
  return importPairs(sf).map(([imported]) => imported);
}

/** The local name `measure` is bound to (`import { measure as m }`). Pure. */
function measureLocal(sf: ts.SourceFile): string {
  return importPairs(sf).find(([i]) => i === "measure")?.[1] ?? "measure";
}

/** What a statement default-exports, ESM or `.cjs`, if it exports anything. */
function exported(s: ts.Statement): ts.Expression | null {
  if (ts.isExportAssignment(s) && s.isExportEquals !== true)
    return s.expression;
  // `.cjs` files say `module.exports = defineEval(…)`.
  if (ts.isExpressionStatement(s) && ts.isBinaryExpression(s.expression))
    return s.expression.right;
  return null;
}

/** The `defineEval(…)` call of a default export, if any. */
function defineEvalCall(sf: ts.SourceFile): ts.CallExpression | null {
  for (const s of sf.statements) {
    const e = exported(s);
    if (e && ts.isCallExpression(e) && e.expression.getText() === "defineEval")
      return e;
  }
  return null;
}

/** The member a `measure.<member>(…)` call names, or null for any other node. */
function measureMember(
  sf: ts.SourceFile,
  n: ts.Node | undefined,
): string | null {
  if (!n || !ts.isCallExpression(n)) return null;
  const callee = n.expression;
  return ts.isPropertyAccessExpression(callee) &&
    callee.expression.getText() === measureLocal(sf)
    ? callee.name.text
    : null;
}

/** The kind each `measure.*` member declares, from the runner's own table. */
const KIND_OF_MEMBER: ReadonlyMap<string, EvalKind> = new Map(
  EVAL_KINDS.map((k) => [MEASURE_NAMES[k], k]),
);

/**
 * What a `defineEval` argument declares: a `measure.*` call names a member
 * (a typo'd one is kept as written, so it fails "exactly one"); an object
 * literal names the measurement keys among its properties. Pure.
 */
function declaredIn(sf: ts.SourceFile, n: ts.Node | undefined): string[] {
  const member = measureMember(sf, n);
  if (member !== null)
    return [KIND_OF_MEMBER.get(member) ?? `measure.${member}`];
  if (!n || !ts.isObjectLiteralExpression(n)) return [];
  return n.properties
    .map((pr) => pr.name?.getText().replace(/^["']|["']$/g, "") ?? "")
    .filter((k) => (KINDS as readonly string[]).includes(k));
}

/** Does the module default-export a `defineEval(…)` of a literal or a `measure.*` call? Pure. */
export function defaultExportsDefineEval(sf: ts.SourceFile): boolean {
  const first = defineEvalCall(sf)?.arguments[0];
  return (
    first !== undefined &&
    (ts.isObjectLiteralExpression(first) || measureMember(sf, first) !== null)
  );
}

/**
 * The measurements a `defineEval(…)` default export declares, across both of
 * its arguments: a measurement key or a second `measure.*` call among the hooks
 * is a second measurement. A `measure.*` member that is not one of the three is
 * returned as written (`measure.triggerRat`), never as a kind. Pure.
 *
 * Catching "exactly one" HERE and not only at run time is the point: a typo'd
 * kind is a file the runner would refuse — a correct verdict, delivered at the
 * moment somebody is trying to spend money.
 */
export function declaredKeys(sf: ts.SourceFile): string[] {
  const args = defineEvalCall(sf)?.arguments ?? [];
  return args.slice(0, 2).flatMap((a) => declaredIn(sf, a));
}

/** The three measurements, mirrored from `EVAL_KINDS` (asserted below). */
const KINDS = [
  "runEval",
  "measureTriggerRate",
  "measureSelectionMatrix",
] as const;

/** Every property a file breaks, one line each; empty when it is a description. Pure. */
export function shapeProblems(f: string, src: string): string[] {
  const sf = parse(f, src);
  const keys = declaredKeys(sf);
  const paid = importedNames(sf).filter((n) =>
    (PAID as readonly string[]).includes(n),
  );
  return [
    defaultExportsDefineEval(sf)
      ? ""
      : `${f}: must \`export default defineEval(measure.<kind>(…))\``,
    topLevelAwaits(sf).length === 0
      ? ""
      : `${f}: the module body awaits — importing this file does work`,
    keys.length === 1 && keys.every((k) => k in MEASURE_NAMES)
      ? ""
      : `${f}: must declare EXACTLY one measurement (found ${JSON.stringify(keys)})`,
    paid.length === 0 ? "" : `${f}: imports a paid runner (${paid.join(", ")})`,
  ].filter((p) => p !== "");
}

const FILES = globSync("**/*.eval.{mjs,cjs,js,mts,cts,ts}", {
  ignore: ["node_modules/**", "dist/**"],
  dot: true,
}).sort();

describe("every eval file in this repo describes its eval", () => {
  test("there are eval files to check", () => {
    // A glob that silently matches nothing turns this whole gate green.
    assert.ok(FILES.length >= 19, `only found ${String(FILES.length)}`);
  });

  test.each(FILES)("%s", (f) => {
    assert.deepEqual(shapeProblems(f, readFileSync(f, "utf8")), []);
    // Free, and the thing people should reach for instead of `import()`.
    execFileSync("node", ["--check", f], { stdio: "pipe" });
  });
});

// --- fires on a planted defect ------------------------------------------------
//
// "Silent on a clean corpus" alone is indistinguishable from dead code. These
// plant each half of the old shape and assert the checks catch it.

describe("the gate fires on the shape it replaced", () => {
  test("a top-level await is caught, and one inside a function is NOT", () => {
    const bad = parse(
      "x.eval.mjs",
      `import { paid_runEval } from "testbud/eval";\nconst report = await paid_runEval({});\n`,
    );
    assert.equal(topLevelAwaits(bad).length, 1);

    // The quiet half: `assert` and `skipIf` are allowed to be async — that is
    // the entire point of moving the work into them.
    const good = parse(
      "x.eval.mjs",
      `export default defineEval(measure.outcome({}), { assert: async (r) => { await check(r); } });\n`,
    );
    assert.deepEqual(topLevelAwaits(good), []);
  });

  test("a paid import is caught, and the free ones are not", () => {
    assert.deepEqual(
      importedNames(
        parse(
          "x.eval.mjs",
          `import { measureTriggerRate, formatTriggerRateReport } from "../../dist/eval.js";\n`,
        ),
      ).filter((n) => (PAID as readonly string[]).includes(n)),
      ["measureTriggerRate"],
    );
    assert.deepEqual(
      importedNames(
        parse(
          "x.eval.mjs",
          `import { defineEval, measure, check } from "testbud";\nimport { assertRates } from "testbud/eval";\n`,
        ),
      ).filter((n) => (PAID as readonly string[]).includes(n)),
      [],
    );
  });

  test("a file that runs its eval at top level fails the default-export check too", () => {
    assert.equal(
      defaultExportsDefineEval(
        parse(
          "x.eval.mjs",
          `const r = await runEval({});\nexport default r;\n`,
        ),
      ),
      false,
    );
    for (const src of [
      `export default defineEval({ runEval: {} });\n`,
      `export default defineEval(measure.outcome({}));\n`,
    ])
      assert.equal(defaultExportsDefineEval(parse("x.eval.mjs", src)), true);
    // A spec handed over bare is not a measurement.
    assert.equal(
      defaultExportsDefineEval(
        parse("x.eval.mjs", `export default defineEval(spec, {});\n`),
      ),
      false,
    );
  });
});

test("the key list here mirrors the one the runner reads", () => {
  // Two lists of the same five names is how a sixth measurement gets declared,
  // shipped, and silently never checked.
  assert.deepEqual([...KINDS].sort(), [...EVAL_KINDS].sort());
});

test("the exactly-one check fires on a typo and on a double declaration, in the object form", () => {
  const keys = (src: string, f = "x.eval.mjs") => declaredKeys(parse(f, src));
  assert.deepEqual(keys(`export default defineEval({ runEval: {} });\n`), [
    "runEval",
  ]);
  // A typo is not a measurement — the file would declare nothing.
  assert.deepEqual(
    keys(`export default defineEval({ measureTrigerRate: {} });\n`),
    [],
  );
  assert.deepEqual(
    keys(
      `export default defineEval({ measureTriggerRate: {}, runEval: {} });\n`,
    ),
    ["measureTriggerRate", "runEval"],
  );
  // `module.exports = defineEval({…})` — the .cjs spelling — is seen too.
  assert.deepEqual(
    keys(`module.exports = defineEval({ measureTriggerRate: {} });\n`, "x.cjs"),
    ["measureTriggerRate"],
  );
});

test("the exactly-one check reads the `measure.*` spelling, an alias included", () => {
  const keys = (src: string) => declaredKeys(parse("x.eval.mjs", src));
  for (const kind of EVAL_KINDS)
    assert.deepEqual(
      keys(`export default defineEval(measure.${MEASURE_NAMES[kind]}({}));\n`),
      [kind],
    );
  assert.deepEqual(
    keys(
      `import { measure as m } from "testbud";\nexport default defineEval(m.triggerRate({}), { assert });\n`,
    ),
    ["measureTriggerRate"],
  );
});

// --- planted files: each property still fails in the `measure.*` spelling -----

describe("a planted bad file in the `measure.*` spelling fails the gate", () => {
  const dir = mkdtempSync(join(tmpdir(), "testbud-eval-shape-"));
  /** Write a file, read it back as the gate does: its problems and its kinds. */
  const plant = (name: string, body: string) => {
    const f = join(dir, name);
    writeFileSync(f, `import { defineEval, measure } from "testbud";\n${body}`);
    const src = readFileSync(f, "utf8");
    return {
      problems: shapeProblems(name, src).length,
      keys: declaredKeys(parse(name, src)),
    };
  };

  test("a correct file passes — the old gate refused every one", () => {
    assert.deepEqual(
      plant(
        "good.eval.mjs",
        `export default defineEval(measure.triggerRate({ prompts: [] }), { assert: () => {} });\n`,
      ),
      { problems: 0, keys: ["measureTriggerRate"] },
    );
  });

  test("an unknown kind is caught at test time", () => {
    // Guards: `measure.triggerRat(…)` would be an import-time TypeError otherwise.
    assert.deepEqual(
      plant(
        "typo.eval.mjs",
        `export default defineEval(measure.triggerRat({ prompts: [] }));\n`,
      ),
      { problems: 1, keys: ["measure.triggerRat"] },
    );
  });

  test("a second measurement, as a hook key or a second call, is caught", () => {
    for (const second of [`{ runEval: {} }`, `measure.outcome({ task: "t" })`])
      assert.deepEqual(
        plant(
          "two.eval.mjs",
          `export default defineEval(measure.triggerRate({ prompts: [] }), ${second});\n`,
        ),
        { problems: 1, keys: ["measureTriggerRate", "runEval"] },
      );
  });

  test("a top-level await and a paid import are still caught", () => {
    assert.deepEqual(
      plant(
        "spends.eval.mjs",
        `import { paid_runEval, runEval } from "testbud/eval";\nawait paid_runEval({});\nexport default defineEval(measure.outcome({}));\n`,
      ),
      { problems: 2, keys: ["runEval"] },
    );
  });
});
