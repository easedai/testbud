/**
 * The eval lock for a six-concept eval: the engine's `KitLock` port, over the
 * same `withEvalLock` the other measurements go through. `--check` hands
 * the engine the recorded run, whose statistics it judges the CURRENT
 * `assert` over, or fails stale; it never starts the harness. `--update` runs
 * the plan and records its report and bill.
 *
 * The plan is hashed by `KIT_PLAN_LOCK_SPEC` and the run recorded by
 * `./core/eval-kit/record.ts`, both through the lock's one value encoder.
 * Its spec has no required `name`, so the lock is keyed by the eval's `name`
 * or else by the eval FILE that declares it (`evalLockName`).
 */
import type {
  KitLock,
  KitLocked,
  KitOutcome,
  KitRan,
  LockedPlan,
} from "./core/eval-kit/engine.js";
import { recordOfEntry, type LockEntry } from "./core/eval-kit/record.js";
import { resolveLock, withEvalLock } from "./eval.js";
import {
  DISK_SPEC_IO,
  KIT_PLAN_LOCK_SPEC,
  kitLockValue,
} from "./eval-spec-lock.js";

/** What keys a six-concept eval's lock, and what it runs on. */
export interface KitLockKey {
  /** The eval's `name`, else its file's path; none outside `testbud eval`. */
  readonly name: string | undefined;
  /** The harness the runs drive: a lock recorded on one never replays on another. */
  readonly harness: string;
  readonly model: string;
  readonly effort?: string | number;
}

const UNNAMED =
  "testbud eval --check: a cases/task/score/report eval is locked by its " +
  "`name` or by the eval file that declares it; run it as " +
  "`testbud eval <file> --check`, or give it a `name`.";

const isObject = (x: unknown): x is object =>
  typeof x === "object" && x !== null;

/** The `withEvalLock` arguments for `key` and `planned`. */
const lockArgs = (key: KitLockKey, planned: LockedPlan) => ({
  name: key.name,
  unnamed: UNNAMED,
  inputs: { measurement: "eval-kit", harness: key.harness },
  spec: {
    field: KIT_PLAN_LOCK_SPEC,
    value: kitLockValue(planned),
    io: DISK_SPEC_IO,
  },
  model: key.model,
  effort: key.effort,
  lock: resolveLock(),
  refuse: (e: LockEntry) => (e.kind === "unrecorded" ? e.why : undefined),
});

/** The lock over `key`, in the mode and directory the environment sets. */
export function kitLock(key: KitLockKey): KitLock {
  return async <R>(
    planned: LockedPlan,
    run: () => Promise<KitRan<R>>,
  ): Promise<KitLocked<R>> => {
    // The entry a fresh run hands the lock, mapped back to the run it came
    // from; an entry the lock returns that is not here was read from disk.
    const fresh = new WeakMap<object, KitOutcome<R>>();
    const entry: unknown = await withEvalLock<LockEntry>(
      lockArgs(key, planned),
      async () => {
        const ran = await run();
        fresh.set(ran.entry, ran.outcome);
        return ran.entry;
      },
    );
    const live = isObject(entry) ? fresh.get(entry) : undefined;
    return live === undefined
      ? { kind: "replayed", record: recordOfEntry(entry) }
      : { kind: "ran", outcome: live };
  };
}
