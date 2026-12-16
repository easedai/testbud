/**
 * `run.sh`'s result: only a command that RAN has an exit code. "Could not
 * run", "timed out" and "killed" are separate states, never an empty string.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ConfineResult } from "../confine.js";
import {
  shResultOfConfined,
  shResultOfSpawn,
  type RunRequest,
  type RunRequestSchema,
} from "./run.js";

it("the written-out RunRequest is the type its schema decodes", () => {
  // Guards: the public type and the schema a task's request is decoded with
  // cannot drift; a field added to one only fails tsc.
  expectTypeOf<RunRequest>().toEqualTypeOf<typeof RunRequestSchema.Type>();
});

const confined = (patch: Partial<ConfineResult & { launched: true }>) =>
  ({
    launched: true,
    status: 0,
    signal: null,
    stdout: " out \n",
    stderr: "",
    filesWritten: [],
    createdDangerous: [],
    timedOut: false,
    egress: [],
    ...patch,
  }) satisfies ConfineResult;

describe("shResultOfConfined", () => {
  it("maps each way a sandboxed command can end", () => {
    // Guards: a sandbox that did not start the command is not exit 0 with empty output.
    expect(
      [
        confined({}),
        confined({ status: null, signal: "SIGKILL" }),
        confined({ timedOut: true, status: null }),
        { launched: false, stderr: "no bwrap" } satisfies ConfineResult,
      ].map((r) => shResultOfConfined(r, 500).state),
    ).toEqual(["exited", "killed", "timed-out", "not-started"]);
  });

  it("keeps the exit code of a command that ran and failed", () => {
    // Guards: "ran and failed" keeps its code, apart from "could not run".
    expect(shResultOfConfined(confined({ status: 2 }), 500)).toMatchObject({
      state: "exited",
      exitCode: 2,
    });
  });
});

describe("shResultOfSpawn", () => {
  it("maps each way a host command can end", () => {
    const base = { status: 0, signal: null, stdout: "ok" };
    // Guards: ENOENT and a timeout are states of their own, never an empty stdout.
    expect(
      [
        base,
        { ...base, status: null, signal: "SIGTERM" },
        { ...base, status: null, error: { code: "ETIMEDOUT", message: "t" } },
        { ...base, status: null, error: { code: "ENOENT", message: "no sh" } },
      ].map((r) => shResultOfSpawn(r, 500).state),
    ).toEqual(["exited", "killed", "timed-out", "not-started"]);
  });
});
