/**
 * `lossOf` and `classifyRun` (`./run-loss.ts`): a run that did not complete is
 * lost, with what ended it as a type, whatever the driver says; the driver can
 * only add a reason to a run that completed; and only a finished run comes
 * out as the `FinishedOut` a scorer reads.
 */
import { describe, expect, it } from "vitest";
import type { RunOut } from "./eval-driver.js";
import { classifyRun, lossOf, type FinishedOut } from "./run-loss.js";

const clean = { runError: () => null };
const failing = { runError: () => "turn failed" };

describe("lossOf", () => {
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
    const done: RunOut = { code: 0, stdout: "" };
    // Guards: a clean exit with no driver reason is evidence.
    expect(lossOf(done, clean)).toBeNull();
    expect(lossOf(done, {})).toBeNull();
    // Guards: the driver's reason is kept as the harness's own error.
    expect(lossOf(done, failing)?.cause.kind).toBe("harness-error");
  });

  it("names the exit code it saw", () => {
    const loss = lossOf({ code: 7, stdout: "" }, clean);
    // Guards: the cause carries the code, not only a sentence holding it.
    expect(loss?.cause).toEqual({ kind: "exited", code: 7 });
    // Guards: the classification and the cause come from one decision.
    expect(classifyRun({ code: 7, stdout: "" }, clean)).toMatchObject({
      kind: "lost",
      loss,
    });
  });
});

describe("classifyRun", () => {
  it("hands out a finished run only for evidence, and a lost one with its loss", () => {
    const done: RunOut = { code: 0, stdout: "ok" };
    const killed: RunOut = { code: -1, stdout: "", timedOut: true };
    // Guards (P0): a finished run carries the same output, now as a FinishedOut.
    expect(classifyRun(done, clean)).toEqual({ kind: "finished", out: done });
    // Guards (P0): a lost run is never finished, whatever the driver says.
    expect(classifyRun(killed, clean)).toMatchObject({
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
});
