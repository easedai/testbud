/**
 * The host's child-process primitive on real processes: Node itself is the
 * child (`process.execPath -e ...`), so the same test runs on macOS and Linux
 * with no shell in between. Each case pins one way a child ends.
 */
import { test } from "vitest";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { getEventListeners } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Readable } from "node:stream";

import type { ChildRequest, ChildRun } from "../core/child-run.js";
import { makeTmpDir } from "../core/tmp-root.js";
import { runChild, textOf } from "./child-run.io.js";

/** A run of `node -e script` with `timeoutMs`. */
function node(script: string, timeoutMs: number): ChildRequest {
  return {
    binary: process.execPath,
    args: ["-e", script],
    cwd: makeTmpDir("child-run"),
    env: {},
    timeoutMs,
  };
}

/** The run's termination, failing when it never started. */
function terminationOf(r: ChildRun): unknown {
  assert.equal(r.kind, "ran");
  return r.kind === "ran" ? r.termination : undefined;
}

test("a child that exits reads exited with its code, and both streams are read", async () => {
  const r = await runChild(
    node(
      'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)',
      30_000,
    ),
  );
  assert.deepEqual(r, {
    kind: "ran",
    termination: { kind: "exited", code: 3 },
    stdout: "out",
    stderr: "err",
  });
});

test("a child past the deadline is killed and reads timed-out, never exit 0", async () => {
  const r = await runChild(node("setTimeout(() => {}, 30000)", 300));
  // Guards: testbud#743 — the timer's kill is a timeout, not a clean exit.
  assert.deepEqual(terminationOf(r), { kind: "timed-out", afterMs: 300 });
});

test("a child a signal kills, not the timer, reads signalled", async () => {
  const r = await runChild(
    node('process.kill(process.pid, "SIGKILL")', 30_000),
  );
  assert.deepEqual(terminationOf(r), { kind: "signalled", signal: "SIGKILL" });
});

test("a child that exited 0 before the deadline, with its close after it, reads exited 0", async () => {
  // The review's race, made deterministic: the timer fires on a child that
  // already exited and has not closed yet. Here a grandchild holds stdout
  // open past the deadline; in the review the host's event loop was busy.
  const grandchild =
    'require("node:child_process").spawn(process.execPath, ' +
    '["-e", "setTimeout(() => {}, 1500)"], ' +
    '{ stdio: ["ignore", "inherit", "inherit"] }).unref()';
  const r = await runChild(node(grandchild, 300));
  // Guards: a run that finished is never read as killed, though the timer fired.
  assert.deepEqual(terminationOf(r), { kind: "exited", code: 0 });
});

test("a child a signal kills before the deadline, with its close after it, reads signalled", async () => {
  // The child dies of its own SIGKILL at once; a grandchild holds the pipes
  // past the deadline, so the timer fires on a child already dead.
  const grandchild =
    'require("node:child_process").spawn(process.execPath, ' +
    '["-e", "setTimeout(() => {}, 1500)"], ' +
    '{ stdio: ["ignore", "inherit", "inherit"] }).unref(); ' +
    'process.kill(process.pid, "SIGKILL")';
  const r = await runChild(node(grandchild, 300));
  // Guards: a timer that sent no kill never turns an earlier crash into a timeout.
  assert.deepEqual(terminationOf(r), { kind: "signalled", signal: "SIGKILL" });
});

/**
 * A child that starts a grandchild holding its stdout, prints the grandchild's
 * pid, and outlives any deadline. `detachGrandchild` puts the grandchild in a
 * group of its own, out of reach of a kill sent to the child's group.
 */
function holdsStdout(detachGrandchild: boolean, marker: string): string {
  const grandchild = `setTimeout(() => require("node:fs").writeFileSync(${JSON.stringify(marker)}, "alive"), 800); setTimeout(() => {}, 30000)`;
  return (
    `const g = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], ` +
    `{ stdio: ["ignore", "inherit", "inherit"], detached: ${String(detachGrandchild)} }); ` +
    "process.stdout.write(String(g.pid)); setTimeout(() => {}, 30000)"
  );
}

test("a timed-out child whose grandchild holds stdout ends at the deadline, the grandchild killed with it", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  const r = await runChild(node(holdsStdout(false, marker), 300));
  // Guards: testbud#1190 — the kill reaches the child's whole group, so `close` comes.
  assert.deepEqual(terminationOf(r), { kind: "timed-out", afterMs: 300 });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  // Guards: the grandchild died with the group; alive, it writes the marker at 800 ms.
  assert.equal(existsSync(marker), false);
}, 10_000);

test("a timed-out child whose grandchild left its group still ends, and keeps what it printed", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  const r = await runChild(node(holdsStdout(true, marker), 300));
  assert.equal(r.kind, "ran");
  const pid = r.kind === "ran" ? Number(r.stdout) : Number.NaN;
  try {
    // Guards: testbud#1190 — past the grace our ends of the pipes are cut, so the run ends.
    assert.deepEqual(terminationOf(r), { kind: "timed-out", afterMs: 300 });
    // Guards: cutting the pipes keeps the output read before the cut.
    assert.ok(Number.isInteger(pid) && pid > 0, `stdout: ${JSON.stringify(r)}`);
  } finally {
    if (Number.isInteger(pid) && pid > 0) process.kill(pid, "SIGKILL");
  }
}, 10_000);

/** How long `runChild` took to come back with `req`'s result, and the result. */
async function timed(req: ChildRequest) {
  const at = performance.now();
  const r = await runChild(req);
  return { r, ms: performance.now() - at };
}

test("an already-aborted run is stopped at once: signalled, never timed-out, never run to its deadline", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  const signal = AbortSignal.abort();
  const { r, ms } = await timed({
    ...node(holdsStdout(false, marker), 30_000),
    signal,
  });
  // Guards: testbud#1285 — a cancelled run is not charged as a timeout (#416).
  assert.deepEqual(terminationOf(r), { kind: "signalled", signal: "SIGKILL" });
  // Guards: it ends within the grace, far before its 30 s deadline.
  assert.ok(ms < 5000, `took ${String(ms)} ms`);
  // Guards: the abort listener is gone once the run is.
  assert.equal(getEventListeners(signal, "abort").length, 0);
}, 10_000);

test("an abort mid-run whose grandchild holds stdout ends within the grace, the grandchild killed with it", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  const stop = new AbortController();
  setTimeout(() => {
    stop.abort();
  }, 300);
  const { r, ms } = await timed({
    ...node(holdsStdout(false, marker), 30_000),
    signal: stop.signal,
  });
  // Guards: testbud#1285 — the abort reaches the child's whole group, so `close` comes.
  assert.deepEqual(terminationOf(r), { kind: "signalled", signal: "SIGKILL" });
  assert.ok(ms < 5000, `took ${String(ms)} ms`);
  // Guards: the abort listener is removed when the run ends.
  assert.equal(getEventListeners(stop.signal, "abort").length, 0);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  // Guards: the grandchild died with the group; alive, it writes the marker at 800 ms.
  assert.equal(existsSync(marker), false);
}, 10_000);

test("an abort mid-run whose grandchild left its group still ends, and keeps what it printed", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  const stop = new AbortController();
  setTimeout(() => {
    stop.abort();
  }, 300);
  const { r, ms } = await timed({
    ...node(holdsStdout(true, marker), 30_000),
    signal: stop.signal,
  });
  const pid = r.kind === "ran" ? Number(r.stdout) : Number.NaN;
  try {
    // Guards: testbud#1285 — past the grace our ends of the pipes are cut, so the run ends.
    assert.deepEqual(terminationOf(r), {
      kind: "signalled",
      signal: "SIGKILL",
    });
    assert.ok(ms < 5000, `took ${String(ms)} ms`);
    assert.ok(Number.isInteger(pid) && pid > 0, `stdout: ${JSON.stringify(r)}`);
  } finally {
    if (Number.isInteger(pid) && pid > 0) process.kill(pid, "SIGKILL");
  }
}, 10_000);

test("a run that ended removes its abort listener, and a later abort leaves it exited", async () => {
  const stop = new AbortController();
  const r = await runChild({
    ...node("process.exit(0)", 30_000),
    signal: stop.signal,
  });
  // Guards: a run that ended leaves no listener on a signal the caller keeps
  // (one per trial would pile up on an eval's shared signal).
  assert.equal(getEventListeners(stop.signal, "abort").length, 0);
  stop.abort();
  // Guards: a signal that fires after the run ends changes nothing about it.
  assert.deepEqual(terminationOf(r), { kind: "exited", code: 0 });
});

test("a child that exited while a grandchild outside its group holds stdout ends within the grace", async () => {
  const marker = join(makeTmpDir("child-run"), "grandchild-alive");
  // The child prints the grandchild's pid and exits 0 at once.
  const held = holdsStdout(true, marker);
  const script =
    held.slice(0, held.lastIndexOf("setTimeout")) + "process.exit(0)";
  const { r, ms } = await timed(node(script, 30_000));
  const pid = r.kind === "ran" ? Number(r.stdout) : Number.NaN;
  try {
    // Guards: a finished child is never held to its deadline by a pipe it no longer owns.
    assert.deepEqual(terminationOf(r), { kind: "exited", code: 0 });
    assert.ok(ms < 5000, `took ${String(ms)} ms`);
    assert.ok(Number.isInteger(pid) && pid > 0, `stdout: ${JSON.stringify(r)}`);
  } finally {
    if (Number.isInteger(pid) && pid > 0) process.kill(pid, "SIGKILL");
  }
}, 10_000);

/**
 * A Node process, leading a group of its own, that runs a child through
 * `runChild`, from a worker thread when `inWorker`. The child writes `started` (its pid) at once and
 * `alive` 800 ms later, if it is still running.
 */
function signalledParent(dir: string, inWorker: boolean): string {
  const child = `const fs = require("node:fs"); fs.writeFileSync(${JSON.stringify(join(dir, "started"))}, String(process.pid)); setTimeout(() => fs.writeFileSync(${JSON.stringify(join(dir, "alive"))}, "alive"), 800); setTimeout(() => {}, 30000)`;
  const req = {
    binary: process.execPath,
    args: ["-e", child],
    cwd: dir,
    env: {},
    timeoutMs: 30_000,
  };
  const url = pathToFileURL(
    join(import.meta.dirname, "..", "..", "dist", "host", "child-run.io.js"),
  ).href;
  const run = `import(${JSON.stringify(url)}).then((m) => m.runChild(${JSON.stringify(req)}))`;
  const started = inWorker
    ? `new (require("node:worker_threads").Worker)(${JSON.stringify(run)}, { eval: true })`
    : run;
  return `${started}; setTimeout(() => {}, 30000)`;
}

/** Wait up to 5 s for `path` to appear. */
async function appears(path: string): Promise<boolean> {
  for (let i = 0; i < 100 && !existsSync(path); i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  return existsSync(path);
}

/** SIGKILL `pid`; a process already gone is fine. */
function killQuietly(pid: number): void {
  if (pid <= 0) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // ESRCH: already gone.
  }
}

/** Ctrl-C the group of a {@link signalledParent}; true when its child outlived it. */
async function outlivesCtrlC(inWorker: boolean): Promise<boolean> {
  const dir = makeTmpDir("child-run");
  const parent = spawn(
    process.execPath,
    ["-e", signalledParent(dir, inWorker)],
    { stdio: "ignore", detached: true },
  );
  const started = join(dir, "started");
  try {
    assert.ok(await appears(started), "the child never started");
    process.kill(-(parent.pid ?? 0), "SIGINT");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return existsSync(join(dir, "alive"));
  } finally {
    killQuietly(
      existsSync(started) ? Number(readFileSync(started, "utf8")) : 0,
    );
    killQuietly(parent.pid ?? 0);
  }
}

test("a Ctrl-C to the terminal's group ends the child, which leads a group of its own", async () => {
  // Guards: testbud#1190 — the detached child misses the terminal's SIGINT, so the relay kills its group.
  assert.equal(await outlivesCtrlC(false), false);
}, 15_000);

test("a Ctrl-C to the terminal's group ends a child a worker thread started", async () => {
  // Guards: a worker thread gets no signals to relay, so its child stays in the terminal's group and dies with it.
  assert.equal(await outlivesCtrlC(true), false);
}, 15_000);

test("a binary that does not exist is not-started with its code, never an exit and never a crash", async () => {
  const missing = join(makeTmpDir("child-run"), "no-such-binary");
  const r = await runChild({ ...node("", 30_000), binary: missing });
  // Guards: testbud#743 — a spawn failure is its own result, settled once.
  assert.equal(r.kind, "not-started");
  assert.ok(r.kind === "not-started");
  assert.equal(r.binary, missing);
  assert.equal(r.code, "ENOENT");
});

test("a stream that errors reads as no output, never an unhandled rejection", async () => {
  const broken = new Readable({
    read() {
      this.destroy(new Error("the pipe broke"));
    },
  });
  // Guards: a child's stream that errors cannot crash the run that reads it.
  assert.equal(await textOf(broken), "");
});
