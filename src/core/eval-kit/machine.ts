/**
 * The port one six-concept eval run's tree lives on: a throwaway directory,
 * its files, a project copied in, and `run.sh` on the host where the eval
 * allowed it. The disk one is `src/host/eval-kit-machine.io.ts`; the tree
 * built on it is `src/eval-kit-tree.ts`.
 */
import type { WorldHost } from "../world-host.js";
import type { SpawnOutcome } from "./run.js";

/** The machine one run's tree lives on. */
export interface KitRunMachine {
  /** A fresh, empty directory for one run. */
  readonly tree: () => string;
  /** Create `dir` and its parents. */
  readonly makeDir: (dir: string) => void;
  /** Write `text` at `path`, creating its parent directories. */
  readonly writeFile: (path: string, text: string) => void;
  /** `path`'s text, or null when no file is there. */
  readonly readFile: (path: string) => string | null;
  /** Remove these trees; never throws. */
  readonly remove: (paths: readonly (string | undefined)[]) => void;
  /** Run `command` with `sh -c` on the host, in `at.cwd`, with no sandbox. */
  readonly hostSh: (
    command: string,
    at: { readonly cwd: string; readonly timeoutMs: number },
  ) => SpawnOutcome;
  /** Copy a project directory into a run's tree; absent, a request naming one is refused. */
  readonly copyProject: WorldHost["copyProject"] | undefined;
}
