/**
 * The recorder's reach over `node:fs`: every function `fs` and `fs/promises`
 * export is either recorded as a read of its path or on the one excluded list
 * with its reason, and that list is the one `docs/harness-testing.md` shows.
 * A function a newer Node adds fails here until it is classified, so an
 * unhooked read cannot replay a stale lock unnoticed.
 *
 * Each recorded name is CALLED under the built recorder on a path that does
 * not exist, and must leave that path in the record: a missing file looked
 * for is what makes the lock go stale when it appears.
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as Schema from "effect/Schema";

import { RECORDED_FS, UNRECORDED_FS } from "./core/eval-fs-surface.js";

const DIST = resolve(import.meta.dirname, "..", "dist");
const DOCS = resolve(import.meta.dirname, "..", "docs", "harness-testing.md");

/** The function-valued own names of a module object. */
function functionsOf(holder: object): readonly string[] {
  return Object.keys(holder).filter(
    (k) => typeof Reflect.get(holder, k) === "function",
  );
}

const excluded = new Set(Object.values(UNRECORDED_FS).flat());

describe("every fs function is recorded or excluded with a reason", () => {
  for (const [where, holder, recorded] of [
    ["fs", fs, RECORDED_FS.fs],
    ["fs/promises", fs.promises, RECORDED_FS.promises],
  ] as const) {
    it(where, () => {
      const names: readonly string[] = recorded;
      const unclassified = functionsOf(holder).filter(
        (n) => !names.includes(n) && !excluded.has(n),
      );
      // Guards: the P0 class — a path-taking call nobody classified replays.
      assert.deepEqual(unclassified, []);
      const both = recorded.filter((n) => excluded.has(n));
      assert.deepEqual(both, []);
    });
  }
});

/** Under the recorder: call each recorded name on a missing path, report which paths landed. */
const PROBE = `
import fs from "node:fs";
const slot = globalThis[Symbol.for("testbud.evalRecorder")];
const names = JSON.parse(process.argv[1]);
const base = "/testbud-probe-missing-" + process.pid + "/";
const swallow = (v) => {
  if (v && typeof v.catch === "function") v.catch(() => {});
  if (v && typeof v.on === "function") v.on("error", () => {});
};
const call = (holder, name, path, ...rest) => {
  try { swallow(holder[name](path, ...rest, () => {})); } catch {}
};
const out = { fs: {}, promises: {}, writeOpen: null };
for (const [where, holder] of [["fs", fs], ["promises", fs.promises]])
  for (const name of names[where]) {
    const path = base + where + "-" + name;
    // A second argument is a destination for a copy, a flag for an open.
    const second = name.startsWith("open") ? [] : [base + "dest-" + name];
    call(holder, name, path, ...second);
    out[where][name] = slot.reads.has(path);
  }
const w = base + "write-open";
try { fs.openSync(w, "w"); } catch {}
try { fs.openSync(w + "-a", "a"); } catch {}
out.writeOpen = slot.reads.has(w) || slot.reads.has(w + "-a");
await new Promise((r) => setTimeout(r, 20));
console.log(JSON.stringify(out));
`;

const ProbeOut = Schema.Struct({
  fs: Schema.Record(Schema.String, Schema.Boolean),
  promises: Schema.Record(Schema.String, Schema.Boolean),
  writeOpen: Schema.Boolean,
});

describe("the recorder", () => {
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      resolve(DIST, "eval-code-recorder.mjs"),
      "--input-type=module",
      "-e",
      PROBE,
      JSON.stringify(RECORDED_FS),
    ],
    { encoding: "utf8" },
  );

  it("records the path of every name it claims, even when it is missing", () => {
    assert.equal(r.status, 0, r.stderr);
    const out = Schema.decodeUnknownSync(ProbeOut)(JSON.parse(r.stdout));
    const missed = [
      ...Object.entries(out.fs).flatMap(([n, ok]) => (ok ? [] : [`fs.${n}`])),
      ...Object.entries(out.promises).flatMap(([n, ok]) =>
        ok ? [] : [`fs.promises.${n}`],
      ),
    ];
    // Guards: `existsSync` on an absent path is a read: its appearing is a change.
    assert.deepEqual(missed, []);
    // Guards: an open for writing (a log the eval appends to) is not a read.
    assert.equal(out.writeOpen, false);
  });
});

/**
 * Each case runs alone, in its own tick, in a file of its own (so its frames
 * carry a `file:` URL, as an eval's do); it reports which names it was
 * recorded as reading and whether it was recorded as listing `process.env`.
 */
const ENV_CASES: Readonly<Record<string, string>> = {
  keyed: `process.env.TB_PROBE_B;`,
  "keyed by `in`": `"TB_PROBE_B" in process.env;`,
  "keyed by Object.hasOwn": `Object.hasOwn(process.env, "TB_PROBE_B");`,
  "keyed right after Object.keys": `Object.keys(process.env).length; process.env.TB_PROBE_B;`,
  "keyed right after a spread": `const c = { ...process.env }; process.env.TB_PROBE_B;`,
  "keyed in a loop over Object.keys": `for (const k of Object.keys(process.env)) if (k.startsWith("TB_PROBE_B")) process.env[k];`,
  "keyed right after JSON.stringify": `JSON.stringify(process.env); process.env.TB_PROBE_B;`,
  spread: `({ ...process.env });`,
  "rest of a destructuring": `const { TB_PROBE_B, ...rest } = process.env;`,
  "JSON.stringify": `JSON.stringify(process.env);`,
  "Object.keys": `Object.keys(process.env);`,
  "Object.entries": `Object.entries(process.env);`,
  "Object.assign": `Object.assign({}, process.env);`,
  "for-in": `for (const k in process.env) k.length;`,
  "a child's env": `execFileSync(process.execPath, ["-e", ""], { env: { ...process.env, X: "1" } });`,
};

const ENV_PROBE = (cases: Readonly<Record<string, string>>): string =>
  `import { execFileSync } from "node:child_process";\n` +
  `const slot = globalThis[Symbol.for("testbud.evalRecorder")];\n` +
  `const out = {};\n` +
  Object.entries(cases)
    .map(
      ([name, body]) =>
        `await new Promise((r) => setTimeout(r));\n` +
        `slot.env.clear(); slot.envEnumerated.clear();\n` +
        `{ ${body} }\n` +
        `out[${JSON.stringify(name)}] = { names: [...slot.env.keys()].sort(), listed: slot.envEnumerated.size > 0 };\n`,
    )
    .join("") +
  `console.log(JSON.stringify(out));\n`;

const EnvOut = Schema.Record(
  Schema.String,
  Schema.Struct({ names: Schema.Array(Schema.String), listed: Schema.Boolean }),
);

describe("the recorder's process.env reads", () => {
  const dir = mkdtempSync(join(tmpdir(), "testbud-env-probe-"));
  const file = join(dir, "probe.mjs");
  writeFileSync(file, ENV_PROBE(ENV_CASES));
  const r = spawnSync(
    process.execPath,
    ["--import", resolve(DIST, "eval-code-recorder.mjs"), file],
    {
      encoding: "utf8",
      env: { ...process.env, TB_PROBE_A: "a", TB_PROBE_B: "b" },
    },
  );
  rmSync(dir, { recursive: true, force: true });
  const out = (): Schema.Schema.Type<typeof EnvOut> => {
    assert.equal(r.status, 0, r.stderr);
    return Schema.decodeUnknownSync(EnvOut)(JSON.parse(r.stdout));
  };

  it("records a read by name, wherever it comes in the tick (#1258)", () => {
    const keyed = Object.keys(ENV_CASES).filter((n) => n.startsWith("keyed"));
    const got = Object.fromEntries(keyed.map((n) => [n, out()[n]?.names]));
    // Guards: the P0 — a variable the result depends on, read by name right
    // after a listing of process.env, must still reach the lock's warning.
    assert.deepEqual(
      got,
      Object.fromEntries(keyed.map((n) => [n, ["TB_PROBE_B"]])),
    );
  });

  it("records a listing as one listing, never as a read of each name", () => {
    const lists = Object.keys(ENV_CASES).filter(
      (n) => !n.startsWith("keyed") && n !== "rest of a destructuring",
    );
    const got = Object.fromEntries(lists.map((n) => [n, out()[n]]));
    // Guards: the machine's variable names never reach a committed lock.
    assert.deepEqual(
      got,
      Object.fromEntries(lists.map((n) => [n, { names: [], listed: true }])),
    );
    // Guards: the one name a destructuring takes is a read; its rest is a listing.
    assert.deepEqual(out()["rest of a destructuring"], {
      names: ["TB_PROBE_B"],
      listed: true,
    });
  });
});

describe("docs/harness-testing.md", () => {
  it("names every excluded function", () => {
    const docs = readFileSync(DOCS, "utf8");
    const unnamed = [...excluded].filter((n) => !docs.includes(`\`${n}\``));
    // Guards: the excluded list a user reads is the list the test enforces.
    assert.deepEqual(unnamed, []);
  });
});
