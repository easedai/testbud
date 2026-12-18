/**
 * The add-only gate's open-union rule (`api-open.ts`), judged through
 * `breakingChanges` the way CI runs it: what an `Open<…>` union may gain in a
 * minor release, and what still breaks a reader who kept a `default` branch.
 */
import { describe, it, expect } from "vitest";
import {
  breakingChanges,
  openMarkerProblem,
  type Finding,
  type Opened,
} from "./api-breaking.ts";

const report = (code: string): string =>
  `## API Report File for "x"\n\n\`\`\`ts\n\n${code}\n\n\`\`\`\n`;

const diff = (base: string, head: string, opened: Opened = {}): Finding[] =>
  breakingChanges(
    new Map([["x.api.md", report(base)]]),
    new Map([["x.api.md", report(head)]]),
    opened,
  );

const kinds = (fs: readonly Finding[]): string[] =>
  fs.map((f) => `${f.name}:${f.reason.kind}`);

const alias = (body: string): string => `// @public\nexport type L = ${body};`;

const LOSS = alias(
  'Open<{ readonly kind: "exited"; readonly code: number } | { readonly kind: "timed-out" }>',
);
const grown = (arm: string): string =>
  alias(
    `Open<{ readonly kind: "exited"; readonly code: number } | { readonly kind: "timed-out" } | ${arm}>`,
  );

describe("open unions: what still fails", () => {
  it("fails an arm added to a closed union", () => {
    // Guards: without the marker nothing changed; a closed union stays closed.
    const base = alias('{ readonly kind: "a" } | { readonly kind: "b" }');
    const head = alias(
      '{ readonly kind: "a" } | { readonly kind: "b" } | { readonly kind: "c" }',
    );
    expect(kinds(diff(base, head))).toEqual(["L:changed"]);
  });

  it("fails an arm removed from an open union, and an arm changed", () => {
    // Guards: Open promises new arms, never that old ones go or change.
    const lost = alias(
      'Open<{ readonly kind: "exited"; readonly code: number }>',
    );
    const changed = alias(
      'Open<{ readonly kind: "exited"; readonly code: string } | { readonly kind: "timed-out" }>',
    );
    expect(kinds(diff(LOSS, lost))).toEqual(["L:changed"]);
    expect(kinds(diff(LOSS, changed))).toEqual(["L:changed"]);
  });

  it("fails an added arm that is not a new tag: a reused tag, no tag, undefined", () => {
    // Guards: each of these compiles a reader's `default` branch into an error
    // (reproduced under tsc --strict in the plan review), so none is growth.
    for (const arm of [
      '{ readonly kind: "exited"; readonly code: string }',
      "{ readonly reason: string }",
      "undefined",
      "string",
    ])
      expect(kinds(diff(LOSS, grown(arm))), arm).toEqual(["L:changed"]);
  });

  it("fails a literal union gaining a literal of another kind, or a repeat", () => {
    // Guards: a reader switching over strings breaks on a number arm.
    const base = alias('Open<"a" | "b">');
    expect(kinds(diff(base, alias('Open<"a" | "b" | 1>')))).toEqual([
      "L:changed",
    ]);
    expect(kinds(diff(base, alias('Open<"a" | "b" | "c" | "c">')))).toEqual([
      "L:changed",
    ]);
  });

  it("fails wrapping a closed union in Open unless the name is listed", () => {
    // Guards: wrap-then-grow across two pull requests would launder any closed
    // union, so opening is itself the finding, lifted only by opened.json.
    const base = alias('{ readonly kind: "a" } | { readonly kind: "b" }');
    const head = alias('Open<{ readonly kind: "a" } | { readonly kind: "b" }>');
    expect(kinds(diff(base, head))).toEqual(["L:opened"]);
    expect(diff(base, head, { "x.api.md": ["L"] })).toEqual([]);
    expect(kinds(diff(base, head, { "other.api.md": ["L"] }))).toEqual([
      "L:opened",
    ]);
  });

  it("fails a parameter's union wrapped in Open, where no listing applies", () => {
    // Guards: opened.json lifts a wrapped type ALIAS only; Open written inline
    // anywhere else is judged as a plain change.
    const f = (t: string) => `// @public\nexport function f(x: ${t}): void;`;
    expect(
      kinds(diff(f('"a" | "b"'), f('Open<"a" | "b">'), { "x.api.md": ["f"] })),
    ).toEqual(["f:signature-changed"]);
  });

  it("fails wrapping and growing in one change, even when listed", () => {
    // Guards: openness is read from the base, so the listing lifts the wrap
    // only; the arm added in the same diff is judged against a closed union.
    const base = alias('{ readonly kind: "a" } | { readonly kind: "b" }');
    const head = alias(
      'Open<{ readonly kind: "a" } | { readonly kind: "b" } | { readonly kind: "c" }>',
    );
    expect(kinds(diff(base, head, { "x.api.md": ["L"] }))).toEqual([
      "L:changed",
    ]);
  });
});

describe("open unions: what passes", () => {
  it("passes a new-tag arm appended to an open union, or inserted mid-list", () => {
    // Guards: the promise the marker makes, in either position.
    expect(
      diff(LOSS, grown('{ readonly kind: "signal"; readonly signal: string }')),
    ).toEqual([]);
    const mid = alias(
      'Open<{ readonly kind: "exited"; readonly code: number } | { readonly kind: "new" } | { readonly kind: "timed-out" }>',
    );
    expect(diff(LOSS, mid)).toEqual([]);
  });

  it("passes a new arm judged by the property that tells arms apart, not a shared one", () => {
    // Guards: `kind` is the same in every base arm, so `inherit` is the tag;
    // a new arm needs a new `inherit`, whatever its `kind`.
    const env = (extra: string) =>
      alias(
        `Open<{ readonly kind: "local"; readonly inherit: "none" } | { readonly kind: "local"; readonly inherit: "all" }${extra}>`,
      );
    expect(
      diff(
        env(""),
        env(' | { readonly kind: "docker"; readonly inherit: "image" }'),
      ),
    ).toEqual([]);
    expect(
      diff(
        env(""),
        env(' | { readonly kind: "local"; readonly inherit: "image" }'),
      ),
    ).toEqual([]);
    expect(
      kinds(
        diff(
          env(""),
          env(' | { readonly kind: "docker"; readonly inherit: "none" }'),
        ),
      ),
    ).toEqual(["L:changed"]);
    expect(kinds(diff(env(""), env(' | { readonly kind: "docker" }')))).toEqual(
      ["L:changed"],
    );
  });

  it("passes a new literal of the same kind, and a reorder whose arms only grew optionally", () => {
    // Guards: arm matching is a bipartite matching, not greedy: the first base
    // arm must not steal the head arm that only the second one fits.
    expect(
      diff(alias('Open<"a" | "b">'), alias('Open<"b" | "c" | "a">')),
    ).toEqual([]);
    const base = alias(
      'Open<{ readonly kind: "a" } | { readonly kind: "a"; readonly b?: 2 }>',
    );
    const head = alias(
      'Open<{ readonly kind: "a"; readonly b?: 2 } | { readonly kind: "a" }>',
    );
    expect(diff(base, head)).toEqual([]);
  });

  it("passes unwrapping Open when no arm changes, and fails it when one is added", () => {
    // Guards: dropping the marker withdraws a promise readers never relied on,
    // but it does not open a door for new arms.
    const open = alias('Open<"a" | "b">');
    expect(diff(open, alias('"a" | "b"'))).toEqual([]);
    expect(kinds(diff(open, alias('"a" | "b" | "c"')))).toEqual(["L:changed"]);
  });
});

describe("openMarkerProblem", () => {
  const root = (code: string) => new Map([["testbud.api.md", report(code)]]);

  it("is silent without Open, and with the identity alias in the root report", () => {
    // Guards: a repository that never uses the marker is not asked for it.
    expect(openMarkerProblem(root(alias('"a"')))).toBeUndefined();
    const ok = root(
      `// @public\nexport type Open<T> = T;\n\n${alias('Open<"a">')}`,
    );
    expect(openMarkerProblem(ok)).toBeUndefined();
  });

  it("refuses a report that uses Open when the root declares none, or a homonym", () => {
    // Guards: a local Open with another body would let the open rule judge a
    // union that promised nothing.
    expect(openMarkerProblem(root(alias('Open<"a">')))).toBeDefined();
    const homonym = root(
      `// @public\nexport type Open<T> = T | undefined;\n\n${alias('Open<"a">')}`,
    );
    expect(openMarkerProblem(homonym)).toBeDefined();
  });
});
