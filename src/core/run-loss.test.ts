/**
 * `classifyRun` (`./run-loss.ts`): a run that did not complete is lost, with
 * what ended it as a type, whatever the driver says; the driver can only add a
 * reason to a run that completed; a completed run whose hook the shell never
 * launched, or whose declared hooks the harness did not report, is lost too;
 * and only a finished run comes out as the `FinishedOut` a scorer reads.
 */
import { describe, expect, it } from "vitest";
import type { ParsedModelRun, RunOut } from "./eval-driver.js";
import type { HookFacts, HookFire } from "./harness-driver.js";
import {
  classifyRun,
  NO_HOOKS,
  stopsItsWorld,
  type FinishedOut,
  type LossReader,
} from "./run-loss.js";

/** A parse whose run reported `hooks`, and nothing else. */
const parsedWith = (hooks: HookFacts): ParsedModelRun => ({
  turns: 1,
  output: "ok",
  toolCalls: [],
  hooks,
  subagents: [],
  replies: { observable: true, items: [] },
  usage: {
    costUsd: 0,
    durationMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
  },
});

const NONE_FIRED: HookFacts = { observable: true, declared: [], fired: [] };

/** A driver whose parser reads `hooks` from every run. */
const reading = (
  hooks: HookFacts = NONE_FIRED,
  runError: LossReader["runError"] = () => null,
): LossReader => ({ parse: () => parsedWith(hooks), runError });

const clean = reading();
const failing = reading(NONE_FIRED, () => "turn failed");

const fire = (code: number, blocked = false): HookFire => ({
  name: "PreToolUse:Bash",
  event: "PreToolUse",
  exit: { reported: true, code },
  blocked,
  output: code === 126 ? "/bin/sh: 1: ./hooks/gate.sh: Permission denied" : "",
});

const firedHooks = (...fired: HookFire[]): HookFacts => ({
  observable: true,
  declared: [],
  fired,
});

const unobservable: HookFacts = {
  observable: false,
  declared: [],
  harness: "blind-harness",
  why: "no hook status lines",
};

const done: RunOut = { code: 0, stdout: "ok" };
const lossOf = (out: RunOut, reader: LossReader) => {
  const c = classifyRun(out, reader, NO_HOOKS);
  return c.kind === "lost" ? c.loss : null;
};

describe("classifyRun: the process and the driver", () => {
  it.each([
    [{ code: 0, stdout: "", timedOut: true }, "timed-out"],
    [{ code: 3, stdout: "" }, "exited"],
    [{ code: -1, stdout: "", signal: "SIGKILL" }, "signal"],
  ] satisfies [RunOut, string][])(
    "a run that did not complete is lost as %j even when the driver calls it clean",
    (out, kind) => {
      // Guards (P0): the process facts decide first; a driver cannot clear them.
      expect(lossOf(out, clean)?.cause.kind).toBe(kind);
    },
  );

  it("a completed run is lost only when the driver says its turn failed", () => {
    // Guards: a clean exit with no driver reason is evidence.
    expect(lossOf(done, clean)).toBeNull();
    expect(lossOf(done, { parse: clean.parse })).toBeNull();
    // Guards: the driver's reason is kept as the harness's own error.
    expect(lossOf(done, failing)?.cause.kind).toBe("harness-error");
  });

  it("names the exit code it saw", () => {
    // Guards: the cause carries the code, not only a sentence holding it.
    expect(lossOf({ code: 7, stdout: "" }, clean)?.cause).toEqual({
      kind: "exited",
      code: 7,
    });
  });

  it("a parser that throws on a completed run loses it as parse-failed", () => {
    const throwing: LossReader = {
      parse: () => {
        throw new Error("not JSON");
      },
    };
    const loss = lossOf(done, throwing);
    // Guards: a parser throw is a typed loss, not a crash inside the one seam.
    expect(loss?.cause).toEqual({ kind: "parse-failed" });
    expect(loss?.why).toContain("not JSON");
  });
});

describe("classifyRun: a hook the shell never launched (testbud#651)", () => {
  it.each([126, 127] as const)(
    "a zero-exit run whose hook exited %i with no decision is lost, naming the hook",
    (code) => {
      const loss = lossOf(done, reading(firedHooks(fire(0), fire(code))));
      // Guards (P0): a run that measured a harness without its hook is never a score.
      expect(loss?.cause).toEqual({
        kind: "hook-not-launched",
        hook: "PreToolUse:Bash",
        event: "PreToolUse",
        exit: code,
      });
      // Guards: the line names the hook it is about.
      expect(loss?.why).toContain("PreToolUse:Bash");
    },
  );

  it("names chmod +x as one cure for 126 and the sandbox as the other", () => {
    const why = lossOf(done, reading(firedHooks(fire(126))))?.why ?? "";
    // Guards: the cure is named, without claiming the exec bit is the only cause.
    expect(why).toContain("chmod +x the file the shell names");
    expect(why).toContain("sandbox");
    expect(why).toContain("Permission denied");
  });

  it.each([
    ["a hook that blocked", fire(2, true)],
    ["a hook that passed", fire(0)],
    ["a hook that decided, then hit 127", fire(127, true)],
    ["a hook that crashed", fire(1)],
  ])("%s keeps the run finished", (_, f) => {
    // Guards (P0): a hook that ran (or decided) is evidence, whatever it returned.
    expect(classifyRun(done, reading(firedHooks(f)), NO_HOOKS).kind).toBe(
      "finished",
    );
  });

  it("an earlier loss wins: a run the timeout killed stays timed-out", () => {
    const killed: RunOut = { code: -1, stdout: "", timedOut: true };
    // Guards: the hook rule only reads a run that completed.
    expect(lossOf(killed, reading(firedHooks(fire(126))))?.cause.kind).toBe(
      "timed-out",
    );
  });

  it("unreported hooks lose a run only when its world registers some", () => {
    const declared = [{ event: "PreToolUse", source: "./hooks/gate.sh" }];
    const blind = reading(unobservable);
    // Guards (P0): a harness that cannot report hooks is not read as "they all ran".
    const lost = classifyRun(done, blind, { declared });
    expect(lost.kind === "lost" && lost.loss.cause).toEqual({
      kind: "hook-launch-unknown",
    });
    // Guards: with no hook to launch, an unreported hook list is no loss.
    expect(classifyRun(done, blind, NO_HOOKS).kind).toBe("finished");
    // Guards: hooks the parse itself declares count as the world's.
    const own = reading({ ...unobservable, declared });
    expect(classifyRun(done, own, NO_HOOKS).kind).toBe("lost");
  });
});

describe("classifyRun: the finished branch", () => {
  it("hands out a finished run only for evidence, with its parse, and a lost one with its loss", () => {
    const killed: RunOut = { code: -1, stdout: "", timedOut: true };
    // Guards (P0): a finished run carries the same output, now as a FinishedOut, and the read the loss rule made.
    expect(classifyRun(done, clean, NO_HOOKS)).toEqual({
      kind: "finished",
      out: done,
      parsed: parsedWith(NONE_FIRED),
    });
    // Guards (P0): a lost run is never finished, whatever the driver says.
    expect(classifyRun(killed, clean, NO_HOOKS)).toMatchObject({
      kind: "lost",
      loss: { cause: { kind: "timed-out" } },
    });
  });

  it("a raw run is not a FinishedOut: only classifyRun makes one", () => {
    const read = (out: FinishedOut): string => out.stdout;
    const raw: RunOut = { code: -1, stdout: "", timedOut: true };
    // @ts-expect-error -- Guards (P0): a scorer's input cannot be a raw, possibly lost run.
    expect(read(raw)).toBe("");
  });

  it("a reader without the driver's parser does not compile", () => {
    // @ts-expect-error -- Guards (P1): the loss rule reads the scorer's own parser, so a reader must carry it.
    expect(classifyRun(done, { runError: () => null }, NO_HOOKS).kind).toBe(
      "lost",
    );
  });
});

describe("stopsItsWorld", () => {
  it("a hook loss stops its world's other trials; a loss of one run does not", () => {
    // Guards: a hook fact repeats on every trial of the same world, so it stops them.
    expect(
      stopsItsWorld({
        kind: "hook-not-launched",
        hook: "h",
        event: "e",
        exit: 127,
      }),
    ).toBe(true);
    expect(stopsItsWorld({ kind: "hook-launch-unknown" })).toBe(true);
    // Guards: a timeout or a rate limit is this run's, never its world's.
    expect(stopsItsWorld({ kind: "timed-out" })).toBe(false);
    expect(stopsItsWorld({ kind: "harness-error" })).toBe(false);
  });
});
