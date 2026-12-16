/**
 * Tests for the one statistic type (src/core/eval-stat.ts): a statistic never
 * turns missing evidence into a number, and its value is read only by name.
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { engineSamples } from "./eval-samples.js";
import { stat } from "./eval-stat.js";
import { runReport } from "./eval-run-report.js";
import { USAGE as U, at, field, untyped } from "./eval-kit.test-support.js";
import type { Stat } from "./eval-kit-types.js";

const count = stat<unknown, number>({ id: "t:count" }, (s) => s.length);
const state = (s: Stat<unknown>): unknown => s.toJSON()["state"];

test("a statistic over no scored run is unmeasured, never 0", () => {
  const s = runReport(
    count,
    [],
    [{ case: {}, index: 0, trial: 0, reason: "errored", why: "rate limit" }],
  );
  assert.equal(state(s), "unmeasured");
  assert.throws(
    () => s.need(),
    /unmeasured: no planned run was scored \(1 errored/,
  );
});

test("a NaN, Infinity or undefined score is an errored run, not a value", () => {
  const xs = runReport(
    stat<number | undefined, number>({ id: "t:sum" }, (s) =>
      s.reduce((a, x) => a + (x.value ?? 0), 0),
    ),
    [at(0, 1), at(1, Number.NaN), at(2, Infinity), at(3, undefined)],
    [],
  );
  assert.equal(state(xs), "partial");
  assert.deepEqual(xs.coverage, {
    planned: 4,
    scored: 1,
    errored: 3,
    cannotTell: 0,
    excluded: 0,
  });
  assert.equal(xs.need({ missing: 0.75 }), 1);
});

test("a statistic whose result holds NaN or cannot-tell is unmeasured", () => {
  const nan = stat<number, { m: number }>({ id: "t:nan" }, () => ({
    m: Number.NaN,
  }));
  assert.equal(state(runReport(nan, [at(0, 1)], [])), "unmeasured");
  const ct = stat<number, number>({ id: "t:ct" }, (_s, _f, info) =>
    info.cannotTell("short"),
  );
  assert.throws(
    () => runReport(ct, [at(0, 1)], []).need(),
    /unmeasured: short/,
  );
});

test("a Stat inside a statistic's value is refused", () => {
  const inner = stat<number, { inner: unknown }>(
    { id: "t:nest" },
    (_s, from, info) => ({
      inner: count(from, info),
    }),
  );
  assert.throws(
    () => runReport(inner, [at(0, 1)], []),
    /value.inner is a Stat/,
  );
});

test("need() refuses a missing share beyond the tolerance, per stratum", () => {
  const byArm = stat<number, number, { arm: string }>(
    { id: "t:arm" },
    (s) => s.length,
    (c) => c.arm,
  );
  const s = runReport(
    byArm,
    [
      ...Array.from({ length: 10 }, (_, i) => ({
        case: { arm: "a" },
        index: i,
        trial: 0,
        value: 1,
        usage: U,
      })),
      ...Array.from({ length: 9 }, (_, i) => ({
        case: { arm: "b" },
        index: 10 + i,
        trial: 0,
        value: 1,
        usage: U,
      })),
    ],
    [{ case: { arm: "b" }, index: 19, trial: 0, reason: "errored", why: "x" }],
  );
  // Guards: pooled the loss is 1/20 = 0.05, but stratum b lost 1/10.
  assert.throws(() => s.need({ missing: 0.05 }), /stratum "b"/);
  assert.equal(s.need({ missing: 0.1 }), 19);
  assert.throws(() => s.need({ missing: 1 }), RangeError);
});

test("a Stat's value is unreadable as a property, and its JSON writes value only when measured", () => {
  const s = runReport(count, [at(0, 1)], []);
  assert.throws(() => s.value, /is a Stat/);
  assert.throws(() => s.kind, /is a Stat/);
  const parsed = (x: unknown): unknown => JSON.parse(JSON.stringify(x));
  assert.equal(field(parsed(s), "value"), 1);
  const p = runReport(
    count,
    [at(0, 1)],
    [{ case: {}, index: 1, trial: 0, reason: "cannot-tell", why: "x" }],
  );
  assert.equal(field(parsed(p), "value"), undefined);
  assert.equal(field(parsed(p), "valueOverScored"), 1);
});

test("stat() refuses anything but the engine's Samples", () => {
  assert.throws(() => count(untyped([]), untyped({})), /not an array/);
  const s = engineSamples([at(0, 1)], []);
  assert.throws(
    () => count(untyped({ scored: s.scored, dropped: s.dropped }), untyped({})),
    /takes the engine's Samples/,
  );
});

test("need()'s advice names a share that, passed back, is accepted", () => {
  const s = runReport(
    count,
    [at(0, 1), at(1, 1)],
    [{ case: {}, index: 2, trial: 0, reason: "errored", why: "x" }],
  );
  const advised = /missing: ([\d.]+)/.exec(
    (() => {
      try {
        s.need();
        return "";
      } catch (e) {
        return String(e);
      }
    })(),
  )?.[1];
  // Guards: 1 of 3 is 0.333…; advice rounded down (0.33) would itself be refused.
  assert.equal(advised, "0.34");
  assert.equal(s.need({ missing: Number(advised) }), 2);
});
