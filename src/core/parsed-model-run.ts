/**
 * The one place a `ModelOutputParser`'s result is normalised.
 *
 * WHY: the port accepts two spellings of a run's turn count and spend (see
 * `ParsedModelRun`): the plain numbers an adapter written before `Reported`
 * returns, and the `Reported` facts. Every reader past this module takes
 * `ReportedModelRun`, so none re-asks which spelling it got. Each field is
 * read by its own tag (`state`), never by whether a sibling field is there: a
 * JavaScript adapter that reports only `{ costUsd: 0.5, durationMs: 10 }` gets
 * its cost read as reported and its tokens as unreported, not passed through
 * as an object no reader understands. The old spelling keeps the meaning it
 * had: a number of turns is reported, a token count is reported, and the cost
 * is reported unless `costObserved` is false. A field the parser left out is
 * unreported, never 0.
 *
 * A built-in driver's public `parse` returns the plain-number spelling a
 * wrapping adapter was written against; its own richer read, which says what
 * the harness did not report, is registered for it ({@link experimental_withReportedRead})
 * and taken by {@link readModelRun} instead.
 *
 * Pure, apart from the registry of built-in reads.
 */
import type {
  ModelOutputParser,
  ParsedModelRun,
  ReportedModelRun,
  RunOut,
  RunUsage,
} from "./eval-driver.js";
import { reported, unreported, type Reported } from "./reported.js";

/** Why an old-shape run's cost is not a number spent. */
const COST_NOT_OBSERVED = "the parser marked the run's cost as not observed";
const LEFT_OUT = (field: string): string =>
  `the parser's result carries no ${field}`;

type HarnessUsage = Omit<RunUsage, "durationMs">;

/** A `Reported` fact, told apart from a plain value by its tag. */
function isReported(x: unknown): x is Reported<unknown> {
  if (typeof x !== "object" || x === null) return false;
  const state: unknown = Reflect.get(x, "state");
  return state === "reported" || state === "unreported";
}

const isNumber = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x);

/** A field read by its own tag: a fact as it is, a number as reported, else unreported. */
function factOf<T>(
  raw: unknown,
  plain: (x: unknown) => T | undefined,
  missing: () => Reported<T>,
): Reported<T> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the tag says it is a fact; its value's type is the port's for this field.
  if (isReported(raw)) return raw as Reported<T>;
  const value = plain(raw);
  return value === undefined ? missing() : reported(value);
}

/** Two plain counts of `u` (`inputTokens`/`outputTokens`), if both are numbers. */
function pairOf(
  u: object,
  a: string,
  b: string,
): readonly [number, number] | undefined {
  const x: unknown = Reflect.get(u, a);
  const y: unknown = Reflect.get(u, b);
  return isNumber(x) && isNumber(y) ? [x, y] : undefined;
}

const plainNumber = (x: unknown): number | undefined =>
  isNumber(x) ? x : undefined;

const missingOf =
  (harness: string) =>
  <T>(field: string) =>
  (): Reported<T> =>
    unreported(harness, LEFT_OUT(field));

/** The parser's cost: unreported where it marked the cost not observed. */
function costOf(
  p: Readonly<ParsedModelRun>,
  harness: string,
): Reported<number> {
  const cost = factOf(
    Reflect.get(p.usage, "costUsd"),
    plainNumber,
    missingOf(harness)<number>("cost"),
  );
  return p.costObserved === false && cost.state === "reported"
    ? unreported(harness, COST_NOT_OBSERVED)
    : cost;
}

/** The parser's spend, each field by its own tag. */
function usageOf(p: Readonly<ParsedModelRun>, harness: string): HarnessUsage {
  const u: object = p.usage;
  const missing = missingOf(harness);
  const tokens = pairOf(u, "inputTokens", "outputTokens");
  const cache = pairOf(u, "cacheCreationTokens", "cacheReadTokens");
  return {
    costUsd: costOf(p, harness),
    tokens: factOf(
      Reflect.get(u, "tokens"),
      () =>
        tokens === undefined
          ? undefined
          : { input: tokens[0], output: tokens[1] },
      missing("token counts"),
    ),
    cacheTokens: factOf(
      Reflect.get(u, "cacheTokens"),
      () =>
        cache === undefined
          ? undefined
          : { creation: cache[0], read: cache[1] },
      missing("cache token counts"),
    ),
  };
}

/**
 * `p` with its turn count and spend as `Reported` facts. `harness` names the
 * harness an `unreported` fact made here is about.
 */
export function reportedModelRun(
  p: Readonly<ParsedModelRun>,
  harness: string,
): ReportedModelRun {
  return {
    output: p.output,
    toolCalls: p.toolCalls,
    ...(p.toolCallsNotCaptured === undefined
      ? {}
      : { toolCallsNotCaptured: p.toolCallsNotCaptured }),
    hooks: p.hooks,
    subagents: p.subagents,
    replies: p.replies,
    ...(p.skills === undefined ? {} : { skills: p.skills }),
    turns: factOf(p.turns, plainNumber, () =>
      unreported(harness, LEFT_OUT("turn count")),
    ),
    usage: usageOf(p, harness),
  };
}

/** The read testbud's engine takes for a built-in driver's public `parse`. */
const READS = new WeakMap<
  ModelOutputParser,
  (out: Readonly<RunOut>) => ReportedModelRun
>();

/**
 * Give `parse`, a driver's public read in the plain-number spelling, the
 * richer `read` testbud's own engine takes for it, which says what the harness
 * did not report. Returns `parse`, so a driver keeps the shape its wrappers
 * read and the engine still learns what a plain 0 hides.
 *
 * @experimental The shape a driver hands its reported read over in may change.
 * @beta
 */
export function experimental_withReportedRead<P extends ModelOutputParser>(
  parse: P,
  read: (out: Readonly<RunOut>) => ReportedModelRun,
): P {
  READS.set(parse, read);
  return parse;
}

/**
 * A run's output read through `parse`: the registered richer read of a
 * built-in parser, else the parser's result normalised.
 */
export function readModelRun(
  parse: ModelOutputParser,
  out: Readonly<RunOut>,
  harness: string,
): ReportedModelRun {
  const read = READS.get(parse);
  return read === undefined ? reportedModelRun(parse(out), harness) : read(out);
}

/**
 * What a run reported it spent, read for the bill only. A run its parser
 * cannot read reported nothing testbud could read, so every field is
 * unreported: billing a lost run never throws and never hides why it was lost.
 */
export function billedUsageOf(
  parse: ModelOutputParser,
  out: Readonly<RunOut>,
  harness: string,
): HarnessUsage {
  try {
    return readModelRun(parse, out, harness).usage;
  } catch {
    const none = <T>(): Reported<T> =>
      unreported(harness, "its parser could not read the run");
    return { costUsd: none(), tokens: none(), cacheTokens: none() };
  }
}
