/**
 * Tests for the LLM judge (src/judge.ts). The model call itself needs claude +
 * auth; what is pinned here is everything around it, with the process call
 * injected: a reply is read into a verdict or "no verdict", and a call that
 * could not give one (spawn failure, timeout, non-zero exit, API error,
 * a reply without a score) throws CannotTellError instead of grading 0.
 */
import { test } from "vitest";
import assert from "node:assert/strict";
import type { SpawnSyncReturns } from "node:child_process";

import { CannotTellError } from "./core/cannot-tell-error.js";
import { judgeWith, readJudgeReply, type JudgeSpawn } from "./judge.js";

const verdictOf = (stdout: string, threshold?: number) => {
  const r = readJudgeReply(stdout, threshold);
  assert.equal(r.kind, "verdict", JSON.stringify(r));
  if (r.kind !== "verdict") throw new Error("unreachable");
  return r.result;
};

test("parses claude --output-format json (verdict in the `result` field)", () => {
  const v = verdictOf(
    JSON.stringify({ result: '{"score": 0.8, "reason": "clear and ordered"}' }),
  );
  // Guards: a real verdict in the CLI wrapper still grades, with its reason.
  assert.deepEqual(v, { score: 0.8, pass: true, reason: "clear and ordered" });
});

test("parses a bare / prose-wrapped JSON verdict", () => {
  const v = verdictOf('blah blah {"score": 0.3, "reason": "thin"} trailing');
  // Guards: a prose-wrapped verdict grades against the default 0.5 threshold.
  assert.deepEqual(v, { score: 0.3, pass: false, reason: "thin" });
});

test("respects a custom threshold, and reads the ends of [0,1] as grades", () => {
  // Guards: pass is score ≥ threshold.
  assert.equal(verdictOf('{"score":0.3}', 0.2).pass, true);
  assert.equal(verdictOf('{"score":0.3}', 0.5).pass, false);
  // Guards: 0 and 1 are inside the scale, so they stay verdicts.
  assert.equal(verdictOf('{"score": 1}').score, 1);
  assert.equal(verdictOf('{"score": 0}').score, 0);
});

test("a score outside 0..1 is no verdict, never clamped into a grade", () => {
  for (const stdout of ['{"score": 85}', '{"score": 1.7}', '{"score": -2}']) {
    const r = readJudgeReply(stdout);
    // Guards (P1): a judge answering on a 0-100 scale is not a top grade.
    assert.equal(r.kind, "no-verdict", stdout);
    assert.match(r.kind === "no-verdict" ? r.why : "", /outside 0\.\.1/);
  }
});

test("judgeWith throws CannotTellError on an out-of-range score", () => {
  const spawn: JudgeSpawn = () =>
    res({
      stdout: JSON.stringify({ result: '{"score": 85, "reason": "good"}' }),
    });
  // Guards (P1): the run is lost, as with no verdict, never passed at 1.
  assert.throws(
    () => judgeWith(spawn, { output: "x", rubric: "r" }),
    (e: unknown) =>
      e instanceof CannotTellError && /outside 0\.\.1/.test(e.message),
  );
});

test("a reply without a numeric score is no verdict, never a 0", () => {
  for (const stdout of [
    "",
    "   \n",
    "the model refused, no json here",
    '{"reason": "forgot the score"}',
    "prefix { score: nope, } suffix",
    '{"score": "0.8"}',
    JSON.stringify({ result: "I cannot grade this." }),
  ]) {
    const r = readJudgeReply(stdout);
    // Guards: output with no numeric score is never read as a grade.
    assert.equal(r.kind, "no-verdict", stdout);
  }
});

test("a wrapper marked is_error is no verdict, and the why carries its text", () => {
  const r = readJudgeReply(
    JSON.stringify({
      is_error: true,
      result: 'API Error: 429 {"score": 1}',
    }),
  );
  // Guards: an API error is never parsed as an answer, even one holding a score-shaped string.
  assert.equal(r.kind, "no-verdict");
  assert.match(r.kind === "no-verdict" ? r.why : "", /429/);
});

/** A fake process result; only the fields `judgeWith` reads matter. */
const res = (
  over: Partial<SpawnSyncReturns<string>>,
): SpawnSyncReturns<string> => ({
  pid: 1,
  output: [],
  stdout: "",
  stderr: "",
  status: 0,
  signal: null,
  ...over,
});

const errno = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`spawnSync claude ${code}`), { code });

/** The CannotTellError `judgeWith` throws over `spawn`, with its why. */
const whyOf = (spawn: JudgeSpawn, timeoutMs?: number): string => {
  try {
    judgeWith(spawn, { output: "o", rubric: "r", timeoutMs });
  } catch (e) {
    assert.ok(e instanceof CannotTellError, String(e));
    const [r] = e.results;
    assert.equal(r.verdict, "unknown");
    assert.equal(r.verdict === "unknown" && r.harness, "judge");
    return r.verdict === "unknown" ? r.why : "";
  }
  throw new Error("judgeWith returned a verdict");
};

/** Calls that give no verdict, each with the cause its why must carry. */
const NO_VERDICT: readonly (readonly [string, JudgeSpawn, RegExp])[] = [
  [
    "spawn threw",
    () => {
      throw new Error("EPERM");
    },
    /EPERM/,
  ],
  ["timeout", () => res({ error: errno("ETIMEDOUT"), status: null }), /1234/],
  [
    "missing CLI",
    () => res({ error: errno("ENOENT"), status: null }),
    /ENOENT/,
  ],
  [
    "argv too large",
    () => res({ error: errno("E2BIG"), status: null }),
    /E2BIG/,
  ],
  [
    "buffer overflow",
    () => res({ error: errno("ENOBUFS"), status: null }),
    /ENOBUFS/,
  ],
  [
    "other error",
    () => res({ error: errno("EACCES"), status: null }),
    /EACCES/,
  ],
  [
    "non-zero exit",
    () => res({ status: 1, stderr: "rate limited\nmore detail" }),
    /rate limited/,
  ],
  [
    "non-zero exit with an is_error wrapper",
    () =>
      res({
        status: 1,
        stdout: JSON.stringify({ is_error: true, result: "API Error: 529" }),
      }),
    /529/,
  ],
  ["killed", () => res({ status: null, signal: "SIGKILL" }), /SIGKILL/],
  ["exit 0, no score", () => res({ stdout: "no json" }), /no json/],
];

test("a call that gives no verdict throws CannotTellError naming why", () => {
  for (const [name, spawn, why] of NO_VERDICT) {
    // Guards: a missing CLI, a timeout, a failed exit or an unreadable reply is never a 0 grade, and its why carries the cause.
    assert.match(whyOf(spawn, 1234), why, name);
  }
});

test("a verdict comes back through the injected call, with the prompt and model it was given", () => {
  let seen: readonly string[] = [];
  const v = judgeWith(
    (args) => {
      seen = args;
      return res({ stdout: JSON.stringify({ result: '{"score":0.9}' }) });
    },
    { output: "OUT", rubric: "RUB", threshold: 0.95 },
  );
  // Guards: an exit-0 reply with a score is the verdict, graded against the given threshold.
  assert.deepEqual(v, { score: 0.9, pass: false, reason: "" });
  assert.equal(seen[0], "-p");
  assert.match(seen[1] ?? "", /RUBRIC:\nRUB\n\nOUTPUT:\nOUT/);
  assert.deepEqual(seen.slice(2), [
    "--model",
    "haiku",
    "--output-format",
    "json",
  ]);
});
