/**
 * RECORD: what the eval lock keeps of a six-concept run, and how `--check`
 * reads it back.
 *
 * `--update` records the report as data: each statistic as everything a
 * claim reads of it (its result, coverage, per-case ledger and whether this
 * run planned it), the rest as plain data, all through the lock's one value
 * encoder (`../spec-encode.ts`). A function, a class instance (a Date
 * included), a cycle or a non-finite number is refused by its path, because
 * JSON would write each as something else and `--check` would judge a
 * report that never was. A run whose report does not
 * exist (lost evidence, a refusal, a report that broke the report rule) is
 * not recorded: a lock claims its numbers are a measurement.
 *
 * `--check` restores the statistics and the engine judges the eval's CURRENT
 * `assert` over them: a changed bar is a valid replay with no run.
 *
 * Pure.
 */
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import {
  encodeSpecValue,
  specRefusalText,
  vocab,
  type SpecIO,
} from "../spec-encode.js";
import { refusalAt } from "../spec-field.js";
import { restoredBill, type UsageSummary } from "./bill.js";
import type { KitOutcome } from "./outcome.js";
import { restoreStat } from "./stat.js";
import { innerOf, type CaseLedger } from "./stat-store.js";

/** A recorded run: what it spent and its report, as JSON holds them. */
const KitRecordSchema = Schema.Struct({
  bill: Schema.Struct({
    runs: Schema.Number,
    totalCostUsd: Schema.Number,
    costUnreportedRuns: Schema.Number,
    totalDurationMs: Schema.Number,
    totalInputTokens: Schema.Number,
    totalOutputTokens: Schema.Number,
    tokensUnreportedRuns: Schema.Number,
  }),
  /** The report, each statistic as `{ $stat: … }` (see {@link restoredReport}). */
  report: Schema.Unknown,
});

/** A recorded run: what it spent and its report, as JSON holds them. */
export type KitRecord = typeof KitRecordSchema.Type;

const LockEntrySchema = Schema.Struct({
  kind: Schema.Literal("recorded"),
  record: KitRecordSchema,
});

/** What `--update` hands the lock: a record, or why there is none to write. */
export type LockEntry =
  | { readonly kind: "recorded"; readonly record: KitRecord }
  | { readonly kind: "unrecorded"; readonly why: string };

/** A report holds no directory: none is ever read while encoding it. */
const NO_DIRS: SpecIO = {
  dirHash: (path) => {
    throw new Error(`a report names no directory to hash (${path})`);
  },
};

const STAT_KEY = "$stat";

function isPlainObject(x: unknown): x is object {
  if (typeof x !== "object" || x === null) return false;
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

/**
 * The report with each statistic as everything a claim reads of it; `own`
 * says whether it was computed over this run's plan (`root`), since a claim
 * refuses a statistic of another plan on replay as it did live.
 */
function marked(x: unknown, root: object): unknown {
  const inner = innerOf(x);
  if (inner !== undefined)
    return {
      [STAT_KEY]: {
        of: inner.of,
        own: inner.root === root,
        coverage: inner.coverage,
        result: inner.result,
        cases: [...inner.cases.entries()],
      },
    };
  if (Array.isArray(x)) return x.map((v: unknown) => marked(v, root));
  if (!isPlainObject(x)) return x;
  return Object.fromEntries(
    Object.entries(x).map(([k, v]): readonly [string, unknown] => [
      k,
      marked(v, root),
    ]),
  );
}

const UNMEASURED = "the run measured nothing, so there is no result to record";

/**
 * What the lock records of `outcome`, whose statistics were planned under
 * `root`: only a run that has a report.
 */
export function lockEntryOf(
  outcome: KitOutcome<unknown>,
  root: object,
): LockEntry {
  switch (outcome.kind) {
    case "passed":
    case "measured":
      return recorded(outcome.bill, marked(outcome.report, root));
    case "failed":
      return outcome.report === undefined
        ? { kind: "unrecorded", why: `${UNMEASURED}: ${outcome.why}` }
        : recorded(outcome.bill, marked(outcome.report, root));
    case "incomplete":
    case "refused":
    case "skipped":
      return { kind: "unrecorded", why: `${UNMEASURED}: ${outcome.why}` };
  }
}

function recorded(bill: UsageSummary, report: unknown): LockEntry {
  return Result.match(
    Result.mapError(encodeSpecValue(vocab.data(), report, NO_DIRS), (r) =>
      refusalAt(r, "report"),
    ),
    {
      onSuccess: (json): LockEntry => ({
        kind: "recorded",
        record: { bill: { ...bill }, report: json },
      }),
      onFailure: (refusal): LockEntry => ({
        kind: "unrecorded",
        why: `${specRefusalText(refusal)}: JSON cannot hold this value faithfully, so --check could not replay it`,
      }),
    },
  );
}

const FIX = "delete it and re-run `testbud eval --update`";

const decodeEntry = Schema.decodeUnknownResult(LockEntrySchema);

/** A lock entry read back from disk; anything else throws with the fix. */
export function recordOfEntry(raw: unknown): KitRecord {
  return Result.getOrThrowWith(
    Result.map(decodeEntry(raw), (e) => e.record),
    () =>
      new Error(
        `eval lock: the committed lock does not hold a recorded cases/task/score/report run — ${FIX}`,
      ),
  );
}

const LedgerSchema = Schema.Struct({
  planned: Schema.Number,
  lost: Schema.Number,
  excluded: Schema.Number,
});
const CountsSchema = Schema.Struct({
  planned: Schema.Number,
  scored: Schema.Number,
  errored: Schema.Number,
  cannotTell: Schema.Number,
  excluded: Schema.Number,
});
const StatRecordSchema = Schema.Struct({
  of: Schema.String,
  own: Schema.Boolean,
  coverage: Schema.Struct({
    ...CountsSchema.fields,
    strata: Schema.optional(Schema.Record(Schema.String, CountsSchema)),
  }),
  result: Schema.Union([
    Schema.Struct({
      state: Schema.Literals(["measured", "partial"]),
      value: Schema.Unknown,
    }),
    Schema.Struct({ state: Schema.Literal("unmeasured"), why: Schema.String }),
  ]),
  cases: Schema.Array(Schema.Tuple([Schema.Number, LedgerSchema])),
});
const decodeStat = Schema.decodeUnknownResult(StatRecordSchema);

/** One recorded statistic, restored under `root`. */
function statOf(raw: unknown, root: object, path: string): unknown {
  const rec = Result.getOrThrowWith(
    decodeStat(raw),
    () => new Error(`eval lock: ${path} is not a recorded statistic — ${FIX}`),
  );
  return restoreStat({
    of: rec.of,
    coverage: rec.coverage,
    result: rec.result,
    root: rec.own ? root : undefined,
    cases: new Map<number, CaseLedger>(rec.cases),
  });
}

/**
 * A recorded report with its statistics restored under `root`, so the gate
 * judges claims over them as it judged the run's; anything malformed throws.
 */
export function restoredReport(
  json: unknown,
  root: object,
  path = "report",
): unknown {
  if (Array.isArray(json))
    return json.map((v: unknown, i) =>
      restoredReport(v, root, `${path}[${String(i)}]`),
    );
  if (typeof json !== "object" || json === null) return json;
  const keys = Object.keys(json);
  if (keys.length === 1 && keys[0] === STAT_KEY)
    return statOf(Reflect.get(json, STAT_KEY), root, path);
  return Object.fromEntries(
    keys.map((k): readonly [string, unknown] => [
      k,
      restoredReport(Reflect.get(json, k), root, `${path}.${k}`),
    ]),
  );
}

/** A recorded bill, as the engine's own. */
export const billOfRecord = (r: KitRecord): UsageSummary =>
  restoredBill(r.bill);
