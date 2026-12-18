/**
 * Test doubles for an eval's own pieces: a finished `Run` for a scorer, and
 * an `InputReader` for `cases` and `task`, so a user unit-tests what they
 * wrote without a model run and without a literal of every field. A field
 * added to `Run` in a minor release gets its default here, so a test built
 * on `fakeRun` keeps compiling.
 *
 * Pure.
 */
import { unreported } from "../reported.js";
import { cannotTell } from "./cannot-tell.js";
import type { ScoreContext } from "./def.js";
import { agentText, type Run } from "./run.js";
import type { InputReader } from "./samples.js";

const FAKE = "fakeRun";
const SILENT = "a fake run reports nothing it was not given";

/**
 * What {@link fakeRun} takes: any field of a `Run`, with `output` as a plain
 * string (the run's reply text).
 *
 * @public
 */
export type FakeRunInput = Partial<Omit<Run, "output">> & {
  readonly output?: string;
};

/**
 * A finished `Run` for a unit test of a scorer: a run in which nothing
 * happened (no reply, no tool call, no skill fired, every usage fact
 * unreported, no file, a shell that never started), with the fields you give
 * in `partial` instead.
 *
 * @param partial - the fields the test is about
 *
 * @public
 */
export function fakeRun(partial: FakeRunInput = {}): Run {
  const output = partial.output ?? "";
  return {
    toolCalls: { observable: true, items: [] },
    replies: { observable: true, items: output === "" ? [] : [output] },
    turns: unreported(FAKE, SILENT),
    skills: { observable: true, fired: [] },
    cwd: "/fake-run",
    usage: {
      costUsd: unreported(FAKE, SILENT),
      tokens: unreported(FAKE, SILENT),
      cacheTokens: unreported(FAKE, SILENT),
      durationMs: 0,
    },
    file: () => ({ state: "absent" }),
    sh: () => ({ state: "not-started", why: "a fake run has no shell" }),
    ...partial,
    output: agentText(output),
  };
}

/**
 * What {@link fakeIo} reads: one plugin, its skills, and the declared files.
 *
 * @public
 */
export interface FakeIoInput {
  /** The plugin's name, as its manifest gives it. Default `"plugin"`. */
  readonly plugin?: string;
  /** The skill directory names under the plugin. Default none. */
  readonly skills?: readonly string[];
  /**
   * The skills as they fire on the harness under test (`<plugin>:<skill>` on
   * Claude Code, the bare name on Codex). Default the names in `skills`.
   */
  readonly skillIds?: readonly string[];
  /** Declared files, by path. A path not here is refused, as a missing file is. */
  readonly files?: { readonly [path: string]: string };
}

/**
 * An `InputReader` for a unit test of an eval's `cases` and `task`: every
 * plugin directory reads as the one plugin you describe.
 *
 * @param input - the plugin, its skills and the declared files
 *
 * @public
 */
export function fakeIo(input: FakeIoInput = {}): InputReader {
  const skills = input.skills ?? [];
  const files = input.files ?? {};
  return {
    skillNames: () => skills,
    pluginName: () => input.plugin ?? "plugin",
    skillIds: () => input.skillIds ?? skills,
    read: (path) => {
      const text: unknown = Reflect.get(files, path);
      if (typeof text !== "string")
        throw new Error(`fakeIo: no file at ${JSON.stringify(path)}`);
      return text;
    },
  };
}

/**
 * The context a scorer gets beside the run, for a unit test: the case, the
 * trial, and the engine's own `cannotTell`, so `isCannotTell` recognises
 * what the scorer returns.
 *
 * @param c - the case the run belongs to
 * @param trial - the trial's index, default 0
 *
 * @public
 */
export const fakeContext = <C>(c: C, trial = 0): ScoreContext<C> => ({
  case: c,
  trial,
  cannotTell,
});
