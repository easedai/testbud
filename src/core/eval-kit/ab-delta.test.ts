/**
 * Tests for `abDelta` (./ab-delta.ts): one run per arm, an arm
 * with no scored run and no A/B signal are each "cannot tell", never a
 * verdict, and the coverage is counted per arm.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { runReport } from "./run-report.js";
import { errored, runs, times, untyped } from "./recorded.test-support.js";
import { abDelta } from "./ab-delta.js";
import type { Stat } from "./stat.js";

const json = (s: Stat<unknown>): Readonly<Record<string, unknown>> =>
  s.toJSON();

type Arm = { readonly arm: "before" | "after" };
const arm = (c: Arm) => c.arm;
const ab = (
  before: readonly (number | boolean)[],
  after: readonly (number | boolean)[],
) => [
  ...runs<Arm, number | boolean>({ arm: "before" }, before),
  ...runs<Arm, number | boolean>({ arm: "after" }, after, {
    from: before.length,
  }),
];
const higher = abDelta(arm, {
  baseline: "before",
  treatment: "after",
  better: "higher",
});

test("abDelta: a clear boolean improvement is a measured 'better' (C-ab-signal)", () => {
  const d = runReport(
    higher,
    ab(
      [...times(3, true), ...times(27, false)],
      [...times(27, true), ...times(3, false)],
    ),
    [],
  );
  const v = d.need();
  assert.equal(v.verdict, "better");
  assert.ok(Math.abs(v.delta - 0.8) < 1e-9);
});

test("abDelta: 'lower is better' flips the verdict", () => {
  const lower = abDelta(arm, {
    baseline: "before",
    treatment: "after",
    better: "lower",
  });
  const d = runReport(lower, ab([10, 11, 10, 11], [1, 2, 1, 2]), []);
  assert.equal(d.need().verdict, "better");
  assert.equal(
    runReport(higher, ab([10, 11, 10, 11], [1, 2, 1, 2]), []).need().verdict,
    "worse",
  );
});

test("abDelta: one numeric run per arm is cannot-tell, never a Welch verdict (A9)", () => {
  const d = runReport(higher, ab([0.49], [0.5]), []);
  assert.equal(json(d).state, "unmeasured");
  assert.throws(() => d.need(), /Welch needs at least 2 scored runs per arm/);
});

test("abDelta: overlapping intervals are no signal, so cannot-tell, not a verdict (B2, B2b)", () => {
  for (const [b, t] of [
    [[true], [false]],
    [times(3, true), times(3, false)],
  ] as const) {
    const d = runReport(higher, ab(b, t), []);
    assert.equal(json(d).state, "unmeasured");
    assert.throws(() => d.need(), /no signal/);
  }
});

test("abDelta: an arm with no scored run is cannot-tell, naming the arm", () => {
  const d = runReport(higher, ab(times(5, true), []), [
    errored<Arm>({ arm: "after" }, 9),
  ]);
  assert.throws(() => d.need(), /after: no scored run in this arm/);
});

test("abDelta: null scores in one arm are counted lost in that arm, never read as 0 (B3e)", () => {
  const d = runReport(
    higher,
    ab(times(30, true), times(30, untyped(null))),
    [],
  );
  assert.equal(json(d).state, "unmeasured");
  assert.equal(d.coverage.strata?.after?.cannotTell, 30);
});

test("abDelta: the coverage is counted per arm, so a one-sided loss is not diluted", () => {
  const d = runReport(
    higher,
    ab([...times(3, false), ...times(27, false)], times(27, true)),
    [0, 1, 2].map((i) => errored<Arm>({ arm: "after" }, 100 + i)),
  );
  assert.equal(d.need({ missing: 0.1 }).verdict, "better");
  assert.throws(() => d.need({ missing: 0.05 }), /stratum "after"/);
});

test("abDelta: a third arm's runs are not this delta's plan", () => {
  const three = abDelta((c: { arm: string }) => c.arm, {
    baseline: "a",
    treatment: "b",
    better: "higher",
  });
  const d = runReport(
    three,
    [
      ...runs({ arm: "a" }, times(30, false)),
      ...runs({ arm: "b" }, times(30, true), { from: 30 }),
    ],
    [errored({ arm: "c" }, 99)],
  );
  assert.equal(json(d).state, "measured");
});

test("abDelta parses its options when built: same arm, alpha outside (0, 1), an unknown option", () => {
  assert.throws(
    () =>
      abDelta(arm, {
        baseline: "before",
        treatment: "before",
        better: "higher",
      }),
    /an A\/B compares two arms/,
  );
  // Guards: B2d / J-alpha-field, alpha 1 made every difference a signal.
  for (const alpha of [0, 1, 1.5, Number.NaN])
    assert.throws(
      () =>
        abDelta(arm, {
          baseline: "before",
          treatment: "after",
          better: "higher",
          alpha,
        }),
      TypeError,
    );
  // Guards: P1-ab-alpha-typo, a typo ran at the default alpha.
  assert.throws(
    () =>
      abDelta(
        arm,
        untyped({
          baseline: "before",
          treatment: "after",
          better: "higher",
          aplha: 0.01,
        }),
      ),
    /\["aplha"\] is not an option/,
  );
  assert.throws(
    () =>
      abDelta(
        arm,
        untyped({
          baseline: "before",
          treatment: "after",
          better: "up",
        }),
      ),
    TypeError,
  );
});

test("abDelta: alpha undefined builds and keeps the default 0.05 in its lock key", () => {
  const d = abDelta(arm, {
    baseline: "before",
    treatment: "after",
    better: "higher",
    alpha: undefined,
  });
  assert.deepEqual(d.meta?.key, {
    baseline: "before",
    treatment: "after",
    better: "higher",
    alpha: 0.05,
  });
  assert.ok(Object.isFrozen(d.meta?.key));
});

test("abDelta: numeric arms whose Welch p is not below alpha are cannot-tell, not a verdict", () => {
  const d = runReport(
    higher,
    ab([1, 2, 3, 4, 5], [1.5, 2.5, 3.5, 4.5, 5.5]),
    [],
  );
  // Guards: a mean that moved inside the noise never reads as "better".
  assert.equal(json(d).state, "unmeasured");
  assert.throws(() => d.need(), /no signal: Welch p = /);
});

test("abDelta: two arms that each repeat one value are cannot-tell, not a verdict", () => {
  // Guards: turn counts 3,3 against 4,4 have no variance; Welch read p = 0
  // and the verdict was "better" on two runs per arm.
  for (const [b, t] of [
    [
      [4, 4],
      [3, 3],
    ],
    [
      [2, 2, 2],
      [2, 2, 2],
    ],
  ] as const) {
    const d = runReport(higher, ab(b, t), []);
    assert.equal(json(d).state, "unmeasured");
    assert.throws(() => d.need(), /no signal: zero variance/);
  }
});
