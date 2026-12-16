/**
 * The selection matrix through the eval lock (testbud#1239). A declared
 * `measureSelectionMatrix` used to run whatever the lock mode: `testbud eval
 * --check` started the harness in CI, where nothing may spend a run. It now
 * goes through the same lock as the other two measurements: `--update`
 * records the report, `--check` replays it or fails stale, and only the
 * measurement passed in ever starts a run.
 *
 * Its spec has no `name`, so the lock is keyed by the eval FILE that declares
 * it (`evalLockName` in `./eval-run.ts`); run any other way, it has no lock.
 */
import { posix, relative, resolve, sep } from "node:path";

import type { EvalHost } from "./core/eval-host.js";
import type { ViewOf } from "./core/file-view.js";
import type { EvalLockOptions } from "./eval-lock.js";
import { resolveLock, withEvalLock } from "./eval.js";
import type { SelectionMatrixSpec } from "./eval-define.js";
import { SELECTION_MATRIX_LOCK_SPEC } from "./eval-spec-lock.js";
import { hashDir } from "./eval-cache.js";
import {
  measureSelectionMatrix,
  type SelectionReport,
} from "./scan-behavioral.js";

/** What a locked selection run needs besides the spec. */
export interface SelectionLockRun {
  /** The eval file's path from the working folder ({@link evalLockName}); none outside `testbud eval`. */
  readonly lockName: string | undefined;
  /** How the plugin directory is read: the same view the measurement scans. */
  readonly viewOf: ViewOf;
  /** The machine's sandbox port, for the measurement. */
  readonly host?: EvalHost;
  /** The measurement; called only when the lock does not replay. `measureSelectionMatrix` by default. */
  readonly measure?: (
    view: ReturnType<ViewOf>,
    opts: Omit<SelectionMatrixSpec, "pluginDir">,
  ) => Promise<SelectionReport>;
  /** Overrides the lock's mode and directory (tests); else the environment's. */
  readonly lock?: EvalLockOptions;
}

/**
 * The lock key of an eval file: its path from the working folder, `/`-separated,
 * so the same file keys the same lock on every machine. Pure.
 */
export function evalLockName(cwd: string, file: string): string {
  return relative(cwd, resolve(cwd, file)).split(sep).join(posix.sep);
}

const UNNAMED =
  "testbud eval --check: a selection matrix is locked by the eval file " +
  "that declares it; run it as `testbud eval <file> --check`.";

/** Why a report is not a measurement, so `--update` writes no lock for it. */
const unmeasured = (report: SelectionReport): string | undefined =>
  report.available
    ? undefined
    : `the harness could not run here (${report.note ?? "unavailable"}), so nothing was measured.`;

/** A selection matrix measured, replayed or refused by the eval lock. */
export async function measureSelectionMatrixLocked(
  spec: SelectionMatrixSpec,
  run: SelectionLockRun,
): Promise<SelectionReport> {
  const { pluginDir, ...opts } = spec;
  const measure =
    run.measure ?? ((view, o) => measureSelectionMatrix(view, o, run.host));
  return withEvalLock(
    {
      name: run.lockName,
      unnamed: UNNAMED,
      // Everything is in the spec hash; the view names the measurement.
      inputs: { measurement: "measureSelectionMatrix" },
      spec: {
        field: SELECTION_MATRIX_LOCK_SPEC,
        value: spec,
        io: { dirHash: (dir) => hashDir(run.viewOf(dir).root) },
      },
      model: spec.model ?? "sonnet",
      effort: spec.effort,
      lock: resolveLock(run.lock),
      refuse: unmeasured,
    },
    () => measure(run.viewOf(pluginDir), opts),
  );
}
