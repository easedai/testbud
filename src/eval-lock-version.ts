/**
 * Which on-disk lock versions exist and what each carries: read by
 * `readLock` in `./eval-lock.ts`, which refuses any other.
 */
import { trackedOf } from "./eval-lock-tracked.js";
import { lockSpecHashOf } from "./eval-spec-lock.js";
import type { TrackedInputs } from "./core/eval-tracked.js";

/**
 * On-disk lock-format version, salted into nothing (the lock is keyed by name,
 * not by hash) but VALIDATED on read so an incompatible shape fails loud rather
 * than deserializing into a stale structure. Bump on a breaking shape change.
 *
 * Version 2 adds `tracked` (the code, reads and declared env an eval depends
 * on); version 3 adds `specHash` (the spec's values, `./eval-spec-lock.ts`),
 * with `tracked` optional. Every lock written now is version 3; all three
 * are read, an older one replaying with a note on what it cannot see. A
 * testbud that knows only an older version refuses a newer lock rather than
 * replay it unchecked.
 */
export const LOCK_VERSION = 1;

/** The version of a lock that carries `EvalLock.tracked`. */
export const TRACKED_LOCK_VERSION = 2;

/** The version of a lock that carries `EvalLock.specHash`: every lock written now. */
export const SPEC_LOCK_VERSION = 3;

/** Whether a lock of `version` carries `tracked`: always on 2, when present on 3. */
function tracksIn(version: unknown, tracked: unknown): boolean {
  if (version === SPEC_LOCK_VERSION) return tracked !== undefined;
  return version === TRACKED_LOCK_VERSION;
}

const READ_VERSIONS: readonly unknown[] = [
  LOCK_VERSION,
  TRACKED_LOCK_VERSION,
  SPEC_LOCK_VERSION,
];

/** The three lock versions are read; any other throws with the fix. */
export function assertLockVersion(path: string, version: unknown): void {
  if (READ_VERSIONS.includes(version)) return;
  throw new Error(
    `eval lock: ${path} has unsupported version ${String(version)} ` +
      `(expected ${READ_VERSIONS.map(String).join(", ")}) — re-run \`testbud eval --update\``,
  );
}

/**
 * A read lock's `tracked`, after both versioned fields are parsed: `specHash`
 * is required on version 3 and refused before it, `tracked` is required on
 * version 2, optional on 3 and refused on 1. A field out of place throws.
 */
export function versionedTracked(
  path: string,
  lock: Readonly<Record<string, unknown>>,
): TrackedInputs | undefined {
  lockSpecHashOf(path, lock.version === SPEC_LOCK_VERSION, lock.specHash);
  return trackedOf(path, tracksIn(lock.version, lock.tracked), lock.tracked);
}
