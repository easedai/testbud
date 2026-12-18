/**
 * The machine's one child-process primitive: spawn a program, read both
 * streams, kill it at testbud's deadline, and say how it ended as a
 * `Termination` (the mapping is pure, in `src/core/child-run.ts`). A program
 * that never starts is a `not-started` result, never an unhandled `error`
 * event and never an exit code.
 *
 * The deadline and the kill come from Effect: the child is an
 * `acquireUseRelease` resource whose release kills what is left of it, so an
 * interrupted run never leaves it behind, and the wait for `close` runs under
 * `timeoutOrElse`, whose fallback kills the child and waits for its `close`.
 *
 * The child leads its own process group (`detached`), and every kill goes to
 * the whole group: `close` waits for every holder of the child's pipes, so a
 * grandchild that keeps stdout open would otherwise keep a timed-out run
 * pending (testbud#1190). A grandchild that left the group still holds the
 * pipes, so past the deadline `close` gets a grace, then our ends of the pipes
 * are cut. Out of the terminal's group, the child would miss a Ctrl-C, so
 * while it runs SIGINT, SIGTERM and SIGHUP to this process kill its group
 * first (`stopOnSignal`, the confined path's relay). A worker thread gets no
 * signals to relay, so there the child stays in the terminal's group: a
 * Ctrl-C still ends it, and past the deadline the pipe cut still ends the run.
 */
import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { isMainThread } from "node:worker_threads";

import {
  terminationOfClose,
  type ChildClose,
  type ChildRequest,
  type ChildRun,
} from "../core/child-run.js";
import { runEffect } from "../core/effect-run.js";
import { stopOnSignal } from "./srt-launch.io.js";

/** The signal testbud's timer sends: the one a child cannot catch. */
const KILL_SIGNAL = "SIGKILL";

/** How long `close` may lag the kill before our ends of the pipes are cut. */
const CLOSE_GRACE_MS = 1000;

type Child = ChildProcessByStdio<null, Readable, Readable>;

/** Effect's `Effect` namespace, as `runEffect` hands it in (a type only: no load). */
type EffectApi = (typeof import("effect"))["Effect"];
type Effect<A> = import("effect").Effect.Effect<A>;

/** How the child's life ended: it closed, or it never started. */
type Settled =
  | {
      readonly kind: "closed";
      readonly code: number | null;
      readonly signal: string | null;
    }
  | {
      readonly kind: "not-started";
      readonly code: string;
      readonly message: string;
    };

/** A started child, with its end and its two streams as promises. */
interface Started {
  readonly child: Child;
  readonly settled: Promise<Settled>;
  readonly stdout: Promise<string>;
  readonly stderr: Promise<string>;
  /** Stop relaying this process's signals to the child's group. */
  readonly unrelay: () => void;
}

/** The facts the run ended with, before they are read into a {@link ChildRun}. */
interface Ended {
  readonly started: Started;
  readonly settled: Settled;
  readonly timerSignal?: string;
}

/**
 * Run `req` to its end. Resolves, never rejects, for a program that ran or
 * never started; the deadline kills the child and the result says
 * `timed-out` only when the child died of that kill.
 */
export async function runChild(req: ChildRequest): Promise<ChildRun> {
  const ended = await runEffect(({ Effect }) =>
    Effect.acquireUseRelease(
      Effect.sync(() => start(req)),
      (started) => watched(Effect, req, started),
      (started) =>
        Effect.sync(() => {
          stop(started.child);
          started.unrelay();
        }),
    ),
  );
  return childRunOf(req, ended);
}

/** The child's end; past the deadline, the kill and then the end it caused. */
function watched(
  Effect: Readonly<EffectApi>,
  req: ChildRequest,
  started: Started,
): Readonly<Effect<Ended>> {
  const settled = Effect.promise(() => started.settled);
  return settled.pipe(
    Effect.map((s): Ended => ({ started, settled: s })),
    Effect.timeoutOrElse({
      duration: req.timeoutMs,
      orElse: () => pastDeadline(Effect, started, settled),
    }),
  );
}

/** At the deadline: kill the child's group, then wait (bounded) for its end. */
function pastDeadline(
  Effect: Readonly<EffectApi>,
  started: Started,
  settled: Readonly<Effect<Settled>>,
): Readonly<Effect<Ended>> {
  return Effect.sync(() => stop(started.child)).pipe(
    Effect.flatMap((killed) =>
      graced(Effect, started.child, settled).pipe(
        Effect.map(
          (s): Ended => ({
            started,
            settled: s,
            ...(killed ? { timerSignal: KILL_SIGNAL } : {}),
          }),
        ),
      ),
    ),
  );
}

/**
 * The child's end once its group is killed. A grandchild that left the group
 * can still hold the pipes; past the grace our ends are cut, which lets
 * `close` come (the child itself is dead by then).
 */
function graced(
  Effect: Readonly<EffectApi>,
  child: Readonly<Child>,
  settled: Readonly<Effect<Settled>>,
): Readonly<Effect<Settled>> {
  return settled.pipe(
    Effect.timeoutOrElse({
      duration: CLOSE_GRACE_MS,
      orElse: () =>
        Effect.sync(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }).pipe(Effect.flatMap(() => settled)),
    }),
  );
}

/**
 * Spawn the child, leading its own group where this thread can relay a
 * signal to it, and start reading its end and its streams.
 */
function start(req: ChildRequest): Started {
  const child = spawn(req.binary, [...req.args], {
    cwd: req.cwd,
    env: req.env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: isMainThread,
  });
  return {
    child,
    settled: settledOf(child),
    stdout: textOf(child.stdout),
    stderr: textOf(child.stderr),
    unrelay: stopOnSignal(() => {
      killGroup(child.pid);
    }),
  };
}

/**
 * The text a stream gave before it ended, broke or was cut, never a
 * rejection: a stream read early and awaited only on some paths must never
 * reject unhandled, since that would end the process, the crash this module
 * exists to prevent. A run cut at its deadline keeps what it printed.
 */
export function textOf(stream: Readonly<Readable>): Promise<string> {
  // eslint-disable-next-line functional/prefer-immutable-types -- a capture buffer accumulates by nature.
  const chunks: Buffer[] = [];
  return new Promise((resolve) => {
    stream.on("data", (chunk: Buffer | string) => {
      // eslint-disable-next-line functional/immutable-data -- the read's own buffer, local to this call.
      chunks.push(Buffer.from(chunk));
    });
    // `close` follows an error, so the error itself needs only a listener.
    stream.on("error", () => undefined);
    stream.on("close", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
  });
}

/**
 * The child's end, settled once. `error` with no pid is a spawn that failed;
 * an `error` on a started child (a kill that failed) is not its end, and its
 * `close` still comes. The listener stays on, so no `error` goes unhandled.
 */
function settledOf(child: Readonly<Child>): Promise<Settled> {
  return new Promise((resolve) => {
    child.on("error", (e: Readonly<NodeJS.ErrnoException>) => {
      if (child.pid === undefined)
        resolve({
          kind: "not-started",
          code: e.code ?? "",
          message: e.message,
        });
    });
    child.on("close", (code, signal) => {
      resolve({ kind: "closed", code, signal });
    });
  });
}

/**
 * Kill the child's whole group, the child itself first if it has not exited;
 * true only when this call killed the child, so a child that died before the
 * deadline is never read as timed out. The group goes even when the child is
 * gone: its grandchildren may still hold the pipes.
 */
function stop(child: Readonly<Child>): boolean {
  const running = child.exitCode === null && child.signalCode === null;
  const killed = running && child.kill(KILL_SIGNAL);
  killGroup(child.pid);
  return killed;
}

/** SIGKILL the process group `pid` leads; a group already gone is fine. */
function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, KILL_SIGNAL);
  } catch {
    // ESRCH: every process of the group has exited.
  }
}

/** The run's result, once both streams are read. */
async function childRunOf(req: ChildRequest, e: Ended): Promise<ChildRun> {
  if (e.settled.kind === "not-started")
    return {
      kind: "not-started",
      binary: req.binary,
      code: e.settled.code,
      message: e.settled.message,
    };
  const close: ChildClose = {
    code: e.settled.code,
    signal: e.settled.signal,
    ...(e.timerSignal === undefined ? {} : { timerSignal: e.timerSignal }),
  };
  const [stdout, stderr] = await Promise.all([
    e.started.stdout,
    e.started.stderr,
  ]);
  return {
    kind: "ran",
    termination: terminationOfClose(close, req.timeoutMs),
    stdout,
    stderr,
  };
}
