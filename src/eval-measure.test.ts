/**
 * `measure.*` refuses every key it would otherwise drop, at definition time.
 * The equivalence of the two spellings is in `eval-define.test.ts`; this file
 * is the refusals, called as a JavaScript eval file calls them (no types).
 */
import { test } from "vitest";
import assert from "node:assert/strict";

import { defineEval, EVAL_KINDS, type EvalKind } from "./eval-define.js";
import {
  hookProblem,
  isMeasurement,
  measure,
  MEASURE_NAMES,
  MEASUREMENT,
  NOT_A_MEASUREMENT,
} from "./eval-measure.js";

/** One spec per kind: data, never run. */
const SPECS: Readonly<Record<EvalKind, object>> = {
  runEval: { env: { kind: "local", inherit: "none" }, task: "t", checks: [] },
  measureTriggerRate: { pluginDir: "/p", prompts: ["x one"] },
  measureSelectionMatrix: { pluginDir: "/p" },
};

/** `measure.<name>(spec, ...rest)` called as a JavaScript file would. */
const callMeasure = (kind: EvalKind, ...args: unknown[]): unknown =>
  Reflect.apply(measure[MEASURE_NAMES[kind]], measure, args);

test("a JS `assert` handed to the measurement throws at definition time, never dropped", () => {
  const driver = { runner: () => undefined, parse: () => undefined };
  const assertFn = () => undefined;
  // Guards: the P0 — `{ evalDriver, assert }` moved together lost the gate, exit 0.
  assert.throws(
    () =>
      callMeasure("measureTriggerRate", SPECS.measureTriggerRate, {
        evalDriver: driver,
        assert: assertFn,
      }),
    (e: unknown) =>
      e instanceof TypeError &&
      /`assert` is not an option of measure\.triggerRate/.test(e.message) &&
      /goes in defineEval's second argument/.test(e.message),
  );
  assert.throws(
    () =>
      callMeasure("measureTriggerRate", SPECS.measureTriggerRate, { skip: 1 }),
    /`skip` is not an option of measure\.triggerRate\(…\): its one option is `evalDriver`/,
  );
});

test("outcome and selectionMatrix take no second argument of any kind", () => {
  const driver = { runner: () => undefined, parse: () => undefined };
  const assertFn = () => undefined;
  for (const kind of ["runEval", "measureSelectionMatrix"] as const) {
    assert.throws(
      () => callMeasure(kind, SPECS[kind], { assert: assertFn }),
      /`assert` goes in defineEval's second argument/,
    );
    assert.throws(
      () => callMeasure(kind, SPECS[kind], { evalDriver: driver }),
      /takes one argument, the spec \(got `evalDriver`\)/,
    );
    assert.throws(
      () => callMeasure(kind, SPECS[kind], {}),
      /takes one argument, the spec; only measure\.triggerRate/,
    );
  }
  // A third argument, or an options value that is not an object.
  assert.throws(
    () => callMeasure("measureTriggerRate", SPECS.measureTriggerRate, {}, {}),
    /takes the spec and an optional `\{ evalDriver \}`/,
  );
  assert.throws(
    () => callMeasure("measureTriggerRate", SPECS.measureTriggerRate, 7),
    /takes the spec and an optional/,
  );
  // The quiet half: the driver alone, or no options, builds a measurement.
  assert.ok(
    isMeasurement(
      callMeasure("measureTriggerRate", SPECS.measureTriggerRate, {
        evalDriver: driver,
      }),
    ),
  );
  assert.ok(isMeasurement(callMeasure("runEval", SPECS.runEval)));
  assert.ok(isMeasurement(callMeasure("runEval", SPECS.runEval, undefined)));
});

test("a hook defineEval would drop beside a measurement throws, naming where it goes", () => {
  const m = callMeasure("runEval", SPECS.runEval);
  const define = (...args: unknown[]): unknown =>
    Reflect.apply(defineEval, undefined, args);
  assert.throws(
    () => define(m, { evalDriver: {} }),
    /`evalDriver` goes on the measurement — measure\.triggerRate\(spec, \{ evalDriver \}\)/,
  );
  assert.throws(
    () =>
      define(m, callMeasure("measureTriggerRate", SPECS.measureTriggerRate)),
    /`measureTriggerRate` is a measurement; a file declares exactly one/,
  );
  assert.throws(() => define(m, { asert: () => 1 }), /`asert` is not a hook/);
  assert.throws(() => define(m, 3), /hooks is not an object/);
  // The object form takes no second argument: a stray one is not dropped.
  assert.throws(
    () => define({ runEval: SPECS.runEval }, { assert: () => undefined }),
    (e: unknown) => e instanceof TypeError && e.message === NOT_A_MEASUREMENT,
  );
  // The quiet half: assert and skipIf pass, and so does no hooks argument.
  assert.equal(hookProblem("runEval", { assert: 1, skipIf: 2 }), undefined);
  assert.equal(hookProblem("runEval", undefined), undefined);
  // A hand-built mark naming no kind is not a measurement.
  assert.equal(isMeasurement({ [MEASUREMENT]: "measure" }), false);
  assert.equal(isMeasurement(null), false);
});

test("a third argument to defineEval throws, never dropped", () => {
  const m = callMeasure("measureTriggerRate", SPECS.measureTriggerRate);
  const define = (...args: unknown[]): unknown =>
    Reflect.apply(defineEval, undefined, args);
  // Guards: hooks split across two arguments lost the `assert` in the third, exit 0.
  assert.throws(
    () => define(m, { skipIf: () => false }, { assert: () => undefined }),
    /defineEval takes the measurement and one hooks object/,
  );
  assert.throws(
    () => define({ runEval: SPECS.runEval }, undefined, {}),
    /defineEval takes/,
  );
});

test("a hook written inside the spec throws, for every kind, naming where it goes", () => {
  for (const kind of EVAL_KINDS) {
    for (const hook of ["assert", "skipIf"]) {
      // Guards: `measure.selectionMatrix({ pluginDir, assert })` — that runner
      // checks no spec keys, so the gate was ignored and the eval exited 0.
      assert.throws(
        () => callMeasure(kind, { ...SPECS[kind], [hook]: () => undefined }),
        new RegExp(
          `\`${hook}\` is a hook, not a field of the spec: .*defineEval's second argument`,
        ),
      );
    }
    // The quiet half: the bare spec builds.
    assert.ok(isMeasurement(callMeasure(kind, SPECS[kind])));
  }
});
