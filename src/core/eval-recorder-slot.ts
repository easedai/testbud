/**
 * The one global slot the eval code recorder (`src/eval-code-recorder.mts`,
 * preloaded into an eval process) writes its record to and the lock's machine
 * side (`src/host/eval-tracked.io.ts`) reads. Its own module, with no
 * imports, so the preload loads nothing else to name it.
 */
export const RECORDER_SLOT = Symbol.for("testbud.evalRecorder");
