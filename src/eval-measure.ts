/**
 * `measure.*` — the first argument of `defineEval`: one measurement as a value.
 *
 * `defineEval(measure.triggerRate(spec, { evalDriver }), { assert, skipIf })`
 * declares exactly what `defineEval({ measureTriggerRate: spec, evalDriver,
 * assert, skipIf })` declares. Each builder returns the engine's own descriptor
 * keys with the spec passed BY REFERENCE, so the runner, the lock (keyed and
 * hashed from the spec) and the report are the same in either spelling; the one
 * addition is the {@link MEASUREMENT} mark, a symbol nothing serialises.
 *
 * Every stray key is refused at definition time rather than dropped: a
 * JavaScript author who moves `assert` next to `evalDriver` must be told where
 * it goes, not handed an eval that cannot fail.
 *
 * Type imports only from `eval-define.ts`, which imports this module's values.
 */
import type {
  EvalHooks,
  EvalKind,
  SelectionMatrixSpec,
} from "./eval-define.js";
import type { EvalSpec, TriggerRateSpec } from "./eval.js";

/**
 * Brand on a value built by {@link measure}. A registered symbol, like
 * {@link EVAL_DEFINITION}, so two copies of the package agree; the engine never
 * reads it, and `JSON.stringify` and the lock's canonical form never see it.
 */
export const MEASUREMENT = Symbol.for("testbud.eval.measurement");

/**
 * One declared measurement, built by {@link measure}: what `defineEval`
 * takes as its first argument. `K` is the measurement it declares, and so the
 * report its `assert` receives.
 *
 * @public
 */
export interface Measurement<K extends EvalKind> {
  /** The measurement declared. Set by {@link measure}; never written by hand. */
  readonly [MEASUREMENT]: K;
}

/**
 * The hooks beside a measurement: {@link defineEval}'s second argument. No
 * `evalDriver` here: it goes on the measurement, as
 * `measure.triggerRate(spec, { evalDriver })`.
 *
 * @public
 */
export type MeasurementHooks<K extends EvalKind> = Pick<
  EvalHooks<K>,
  "skipIf" | "assert"
> & { readonly [P in EvalKind | "evalDriver"]?: never };

/**
 * The measurements an eval file can declare, one call each. Each builds a plain
 * value; nothing runs until `testbud eval` reads the file.
 *
 * @public
 */
export interface MeasureVocabulary {
  /**
   * A task over N trials, one configuration or several arms, scored by
   * `checks` or a per-trial `measure(ctx)`. Its report is an `EvalReport`.
   */
  readonly outcome: (spec: EvalSpec) => Measurement<"runEval">;
  /**
   * How often a skill's description fires on the prompts that should fire it.
   * The one measurement with a driver seam: pass `{ evalDriver }` to run it on
   * another harness. Its report is a `TriggerRateReport`.
   */
  readonly triggerRate: (
    spec: TriggerRateSpec,
    options?: Pick<EvalHooks<"measureTriggerRate">, "evalDriver">,
  ) => Measurement<"measureTriggerRate">;
  /**
   * The N×N skill-selection matrix: which skill fires on which skill's
   * prompts. The harness is `spec.adapter`. It has no lock. Its report is a
   * `SelectionReport`.
   */
  readonly selectionMatrix: (
    spec: SelectionMatrixSpec,
  ) => Measurement<"measureSelectionMatrix">;
}

/** Each measurement's name in {@link measure}, keyed by the kind it declares. */
export const MEASURE_NAMES: Readonly<
  Record<EvalKind, keyof MeasureVocabulary>
> = {
  runEval: "outcome",
  measureTriggerRate: "triggerRate",
  measureSelectionMatrix: "selectionMatrix",
};

/** The kinds a measurement can declare: `EVAL_KINDS`, read off {@link MEASURE_NAMES}. */
const MEASURED_KINDS = Object.keys(MEASURE_NAMES);

/** `measure.triggerRate(…)`: a measurement call as an author writes it. */
export function measureCall(kind: EvalKind, args = "…"): string {
  return `measure.${MEASURE_NAMES[kind]}(${args})`;
}

/** Whether a value came from {@link measure}. */
export function isMeasurement(v: unknown): v is Measurement<EvalKind> {
  return (
    typeof v === "object" &&
    v !== null &&
    MEASURED_KINDS.some((k) => k === markOf(v))
  );
}

/** The kind a {@link MEASUREMENT} mark names, read without trusting the shape. */
function markOf(v: object): unknown {
  return Reflect.get(v, MEASUREMENT);
}

/**
 * Why a key handed to `measure.<name>(spec, options)` is refused. Pure, and
 * asserted by a test: a JavaScript author who moved `assert` next to
 * `evalDriver` must be told where it goes, never have it dropped.
 */
export function strayOptionMessage(kind: EvalKind, key: string): string {
  const name = measureCall(kind);
  if (key === "assert" || key === "skipIf")
    return `\`${key}\` is not an option of ${name}: \`${key}\` goes in defineEval's second argument — defineEval(${measureCall(kind, "spec")}, { ${key} }).`;
  if (kind === "measureTriggerRate")
    return key === ""
      ? `${name} takes the spec and an optional \`{ evalDriver }\`.`
      : `\`${key}\` is not an option of ${name}: its one option is \`evalDriver\`.`;
  const got = key === "" ? "" : ` (got \`${key}\`)`;
  return `${name} takes one argument, the spec${got}; only measure.triggerRate(spec, { evalDriver }) takes options.`;
}

/** The keys of an options argument: any key of an object, `""` for a non-object. */
function optionKeys(options: unknown): readonly string[] {
  return typeof options === "object" && options !== null
    ? Object.keys(options)
    : [""];
}

/** The first refused key of `measure.<name>(spec, ...rest)`, if any. */
function strayOption(
  kind: EvalKind,
  rest: readonly unknown[],
): string | undefined {
  const [options, ...more] = rest;
  if (more.length > 0) return "";
  if (options === undefined) return undefined;
  const keys = optionKeys(options);
  // outcome and selectionMatrix take no options at all, an empty object included.
  if (kind !== "measureTriggerRate") return keys[0] ?? "";
  return keys.find((k) => k !== "evalDriver");
}

/**
 * The measurement `measure.<name>(spec, ...rest)` builds: the engine's own
 * descriptor keys, the spec BY REFERENCE. The lock is keyed and hashed from the
 * spec, so it is the same lock in either spelling.
 */
function measurementOf<K extends EvalKind>(
  kind: K,
  spec: unknown,
  rest: readonly unknown[],
): Measurement<K> {
  const stray = strayOption(kind, rest);
  if (stray !== undefined) throw new TypeError(strayOptionMessage(kind, stray));
  const inSpec = specHookProblem(kind, spec);
  if (inSpec !== undefined) throw new TypeError(inSpec);
  // Past `strayOption`, `rest[0]` is absent or an object holding only `evalDriver`.
  const driver: unknown =
    rest[0] === undefined
      ? undefined
      : Reflect.get(Object(rest[0]), "evalDriver");
  return {
    [MEASUREMENT]: kind,
    [kind]: spec,
    ...(driver === undefined ? {} : { evalDriver: driver }),
  };
}

/**
 * Declare what an eval file measures, as the first argument of
 * {@link defineEval}. Each member builds a plain value from the same spec the
 * runner takes, so the committed lock does not move.
 *
 * ```js
 * export default defineEval(
 *   measure.triggerRate({ pluginDir: ".", prompts: [...] }),
 *   { assert: (report) => assertRates(report, { min: 0.6 }) },
 * );
 * ```
 *
 * @public
 */
export const measure: MeasureVocabulary = {
  outcome: (spec, ...rest: readonly unknown[]) =>
    measurementOf("runEval", spec, rest),
  triggerRate: (spec, ...rest: readonly unknown[]) =>
    measurementOf("measureTriggerRate", spec, rest),
  selectionMatrix: (spec, ...rest: readonly unknown[]) =>
    measurementOf("measureSelectionMatrix", spec, rest),
};

/**
 * Why a hooks argument beside a measurement is refused, or `undefined`. Pure.
 * Every key but `assert` and `skipIf` is refused, so nothing is dropped.
 */
export function hookProblem(
  kind: EvalKind,
  hooks: unknown,
): string | undefined {
  if (hooks === undefined) return undefined;
  const key = optionKeys(hooks).find((k) => k !== "assert" && k !== "skipIf");
  if (key === undefined) return undefined;
  if (key === "evalDriver")
    return `defineEval(${measureCall(kind)}, hooks): \`evalDriver\` goes on the measurement — measure.triggerRate(spec, { evalDriver }).`;
  if (MEASURED_KINDS.some((k) => k === key))
    return `defineEval(${measureCall(kind)}, hooks): \`${key}\` is a measurement; a file declares exactly one, as defineEval's first argument.`;
  const what =
    key === "" ? "hooks is not an object" : `\`${key}\` is not a hook`;
  return `defineEval(${measureCall(kind)}, hooks): ${what}; the second argument takes \`assert\` and \`skipIf\`.`;
}

/**
 * The words for a `defineEval` call with more than two arguments: the extra
 * one would be dropped, and with it any `assert` it held. Pure.
 */
export const EXTRA_DEFINE_ARGUMENT =
  "defineEval takes the measurement and one hooks object: defineEval(measure.<kind>(spec), { assert, skipIf }). A third argument would be dropped, and an `assert` in it never called.";

/**
 * Why a spec holds a hook, or `undefined`: `assert` and `skipIf` belong to
 * defineEval, and a runner that checks no spec keys (the selection matrix)
 * would ignore them, leaving an eval that cannot fail. Pure.
 */
function specHookProblem(kind: EvalKind, spec: unknown): string | undefined {
  if (typeof spec !== "object" || spec === null) return undefined;
  const hook = ["assert", "skipIf"].find((k) => Object.hasOwn(spec, k));
  return hook === undefined
    ? undefined
    : `\`${hook}\` is a hook, not a field of the spec: it goes in defineEval's second argument — defineEval(${measureCall(kind, "spec")}, { ${hook} }).`;
}

/** The words for two arguments whose first is not a measurement. Pure. */
export const NOT_A_MEASUREMENT =
  "defineEval(measurement, hooks): the first argument is not a measurement — build it with measure.outcome(spec), measure.triggerRate(spec) or measure.selectionMatrix(spec).";
