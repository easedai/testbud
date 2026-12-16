/**
 * TASK and RUN: what one agent run is asked to do, and what it leaves.
 *
 * A task maps a case to a `RunRequest`, harness-neutral data; the engine runs
 * it and hands the scorer a `Run`. Every fact on a run says whether the harness
 * reported it: a cost is `Reported`, a skill list is `observable` or not, and a
 * shell command is `ShResult`, where only a command that RAN has an exit code.
 *
 * Pure: types and mappers.
 */
import type { EvalUsage } from "../eval-driver.js";
import type { Facts, SkillFacts, ToolCall } from "../harness-driver.js";
import type { ConfineResult } from "../confine.js";
import type { Reported } from "../reported.js";
import * as Schema from "effect/Schema";

declare const agentBrand: unique symbol;

/**
 * Text the AGENT produced (its reply, a file it wrote, a command's stdout in
 * its tree). A report may not hold one (`ReportPath`): a gate over the agent's
 * own words is a gate the agent can write.
 *
 * @public
 */
export type AgentText = string & { readonly [agentBrand]: true };

/** Mark `s` as the agent's. The one place the brand is minted. */
export const agentText = (s: string): AgentText =>
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a brand is minted by an assertion; this is its only mint.
  s as AgentText;

const Files = Schema.Record(Schema.String, Schema.String);

/**
 * The harness-neutral request for one agent run, as a schema: every request a
 * task returns is decoded with it when the run is PLANNED, unknown keys refused.
 */
export const RunRequestSchema = Schema.Struct({
  prompt: Schema.String,
  /** A plugin dir installed for the run. */
  plugin: Schema.optional(Schema.String),
  skillsDir: Schema.optional(Schema.String),
  /** The project the agent starts in: a dir, or literal files. */
  project: Schema.optional(
    Schema.Union([Schema.String, Schema.Struct({ files: Files })]),
  ),
  settings: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  model: Schema.optional(Schema.String),
  effort: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
  tools: Schema.optional(Schema.Array(Schema.String)),
  stubSkillBodies: Schema.optional(Schema.Boolean),
  timeoutMs: Schema.optional(Schema.Finite),
});

/**
 * The request for one agent run. Written out rather than derived from
 * {@link RunRequestSchema}, so a public eval's types carry no schema library;
 * `run.test.ts` fails tsc when the two drift.
 *
 * @public
 */
export interface RunRequest {
  readonly prompt: string;
  /** A plugin dir installed for the run. */
  readonly plugin?: string;
  readonly skillsDir?: string;
  /** The project the agent starts in: a dir, or literal files. */
  readonly project?:
    | string
    | { readonly files: { readonly [path: string]: string } };
  readonly settings?: { readonly [key: string]: unknown };
  readonly model?: string;
  readonly effort?: string | number;
  readonly tools?: readonly string[];
  readonly stubSkillBodies?: boolean;
  readonly timeoutMs?: number;
}

/**
 * What `run.sh` saw. Only a command that RAN has an exit code: "could not run"
 * and "ran and failed" are separate states, never one empty string.
 *
 * @public
 */
export type ShResult =
  | {
      readonly state: "exited";
      readonly exitCode: number;
      readonly stdout: AgentText;
    }
  | { readonly state: "timed-out"; readonly afterMs: number }
  | { readonly state: "killed"; readonly signal: string }
  | { readonly state: "not-started"; readonly why: string };

/**
 * What one finished run carries.
 *
 * @public
 */
export interface Run {
  readonly toolCalls: readonly ToolCall[];
  readonly output: AgentText;
  readonly replies: Facts<string>;
  /** The harness's turn count, or why it reported none (a run the timeout killed). */
  readonly turns: Reported<number>;
  readonly skills: SkillFacts;
  readonly cwd: string;
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly usage: EvalUsage;
  /** A file in the final tree, or null. */
  file(path: string): AgentText | null;
  /** A command in the final tree, inside the trial's sandbox. */
  sh(command: string): ShResult;
}

/** A sandboxed command's outcome as `run.sh` reports it. */
export function shResultOfConfined(
  r: ConfineResult,
  timeoutMs: number,
): ShResult {
  if (!r.launched)
    return {
      state: "not-started",
      why: `the sandbox did not start it: ${r.stderr}`,
    };
  if (r.timedOut) return { state: "timed-out", afterMs: timeoutMs };
  return exitedOrKilled(r.status, r.signal, r.stdout);
}

/** The fields of a host `spawnSync` result `run.sh` reads. */
export interface SpawnOutcome {
  readonly status: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  /** Set when the process could not start (ENOENT) or was stopped by `timeout`. */
  readonly error?: { readonly code?: string; readonly message: string };
}

/** A host command's outcome as `run.sh` reports it. */
export function shResultOfSpawn(r: SpawnOutcome, timeoutMs: number): ShResult {
  if (r.error?.code === "ETIMEDOUT")
    return { state: "timed-out", afterMs: timeoutMs };
  if (r.error !== undefined)
    return { state: "not-started", why: r.error.message };
  return exitedOrKilled(r.status, r.signal, r.stdout);
}

function exitedOrKilled(
  status: number | null,
  signal: string | null,
  stdout: string,
): ShResult {
  if (status !== null)
    return {
      state: "exited",
      exitCode: status,
      stdout: agentText(stdout.trim()),
    };
  return { state: "killed", signal: signal ?? "unknown signal" };
}
