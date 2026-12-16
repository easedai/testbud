/**
 * Driver conformance: the harness-test half of the adapter conformance kit.
 * `runAdapterConformance` is synchronous and checks the ports an adapter holds
 * directly; the harness-test driver sits behind an async thunk, so its methods
 * are checked here, once the thunk resolves. Pure apart from awaiting it and
 * the one stand-in run of the eval's run port, in a throwaway tree.
 *
 * Each check states one promise the runner builds on:
 * - `runtime.versionCheck` reads a version and refuses text that holds none;
 * - `harnessTest.extensionKinds` names each kind once;
 * - `prepareWorld` writes only under the run dir (the copy's digest is taken
 *   from the copy, so a write outside the run dir changes the user's world);
 * - `observeHooks` never invents a fire from a run that printed nothing, and
 *   carries the declared hooks through;
 * - `declaredExtensions` finds nothing undelivered in an empty project;
 * - the live driver's `evalDriver.parse` reports no cost, tokens or turns
 *   from a run that printed nothing: an empty stream is `unreported`, never 0;
 * - the six-concept eval's run port over that driver hands the scorer the
 *   same: a silent run's `Run` carries no cost, tokens or turns, reads the
 *   file the agent wrote, and runs no `sh` on the host unasked. The runner is
 *   a stand-in that prints nothing, so no binary or model is reached.
 */
import { join } from "node:path";

import type { HarnessAdapter } from "./core/adapter.js";
import type { DeclaredHook, HarnessTestDriver } from "./core/harness-driver.js";
import type { ConformanceResult } from "./adapter-conformance.js";
import type { EvalDriver } from "./core/eval-driver.js";
import { reportedModelRun } from "./core/parsed-model-run.js";
import type { HarnessLiveDriver } from "./core/live-driver.js";
import type { Run } from "./core/eval-kit/run.js";
import { liveRunPort } from "./eval-kit-live.js";
import { memoryMachine } from "./eval-kit-tree.js";

type Testable = Extract<HarnessAdapter, { readonly harnessTesting: true }>;

const RUN_DIR = "/testbud-conformance/run";
const WORLD = {
  runDir: RUN_DIR,
  projectDir: `${RUN_DIR}/project`,
  homeDir: `${RUN_DIR}/home`,
  extensions: [],
  settings: { testbudConformance: "{cwd}" },
} as const;
const DECLARED: readonly DeclaredHook[] = [
  { event: "PreToolUse", source: "conformance" },
];

/** `versionCheck` reads a plain triple and refuses text with none. */
function versionProblems(adapter: Testable): readonly string[] {
  const none = adapter.runtime.versionCheck("no version here");
  const high = adapter.runtime.versionCheck("999.0.0");
  return [
    ...(none.kind === "unparsable"
      ? []
      : [
          `runtime.versionCheck read a version out of text with none (${none.kind})`,
        ]),
    ...(high.kind === "supported"
      ? []
      : [`runtime.versionCheck refused 999.0.0 (${high.kind})`]),
  ];
}

/** Each extension kind is a non-empty name, listed once. */
function capsProblems(adapter: Testable): readonly string[] {
  const kinds = adapter.harnessTest.extensionKinds;
  return kinds.every((k) => k.length > 0) &&
    new Set(kinds).size === kinds.length
    ? []
    : [
        `harnessTest.extensionKinds must be distinct non-empty names: [${kinds.join(", ")}]`,
      ];
}

/** `prepareWorld` answers, and every file it writes is under the run dir. */
function worldProblems(driver: HarnessTestDriver): readonly string[] {
  const prepared = driver.prepareWorld(WORLD);
  if (prepared.kind !== "ready")
    return [`prepareWorld refused a plain world: ${prepared.why}`];
  return prepared.writes
    .filter((w) => !w.path.startsWith(`${RUN_DIR}/`))
    .map((w) => `prepareWorld writes outside the run dir: ${w.path}`);
}

/** A silent run: no fire invented, the declared hooks carried through. */
function hookProblems(
  driver: HarnessTestDriver,
  version: string,
): readonly string[] {
  const facts = driver.observeHooks({
    stdout: "",
    stderr: "",
    version,
    declared: DECLARED,
  });
  return [
    ...(facts.declared === DECLARED
      ? []
      : ["observeHooks dropped the declared hooks it was given"]),
    ...(facts.observable && facts.fired.length > 0
      ? ["observeHooks reported a fire from a run that printed nothing"]
      : []),
  ];
}

/** An empty project declares nothing a run could fail to deliver. */
function extensionProblems(driver: HarnessTestDriver): readonly string[] {
  const missing = driver.declaredExtensions(() => undefined, []);
  return missing.length === 0
    ? []
    : [
        `declaredExtensions found undelivered extensions in an empty project: ${missing.join(", ")}`,
      ];
}

/**
 * Check a harness-testable adapter's driver ports; returns the (possibly
 * empty) failure list. An adapter without harness testing has no driver and
 * passes trivially. Internal until #895 decides whether the adapter kit
 * exports it.
 *
 * @internal
 */
/** A silent run (exit 0, no output) reports no usage and no turn count. */
function evalProblems(evalDriver: EvalDriver): readonly string[] {
  const run = reportedModelRun(
    evalDriver.parse({ code: 0, stdout: "" }),
    evalDriver.harness ?? "the eval driver",
  );
  const facts = {
    "usage.costUsd": run.usage.costUsd,
    "usage.tokens": run.usage.tokens,
    "usage.cacheTokens": run.usage.cacheTokens,
    turns: run.turns,
  };
  return Object.entries(facts).flatMap(([name, fact]) =>
    fact.state === "reported"
      ? [
          `evalDriver.parse reported ${name} from a run that printed nothing; a fact the harness did not report is "unreported", never a number`,
        ]
      : [],
  );
}

/** What the scorer saw of a silent run, as problems. */
function silentRunProblems(run: Run): readonly string[] {
  const facts = {
    "usage.costUsd": run.usage.costUsd,
    "usage.tokens": run.usage.tokens,
    "usage.cacheTokens": run.usage.cacheTokens,
    turns: run.turns,
  };
  const written: string | null = run.file("conformance.txt");
  return [
    ...Object.entries(facts)
      .filter(([, fact]) => fact.state === "reported")
      .map(
        ([name]) =>
          `run port: ${name} of a run that printed nothing reached the scorer as reported; it is "unreported", never a number`,
      ),
    ...(written === "written"
      ? []
      : ["run port: run.file did not read the file the agent wrote"]),
    ...(run.sh("true").state === "not-started"
      ? []
      : ["run port: run.sh ran on the host without unconfinedSh"]),
  ];
}

/** A silent run through the six-concept eval's run port, as the scorer sees it. */
async function kitPortProblems(
  harness: string,
  live: HarnessLiveDriver,
): Promise<readonly string[]> {
  const machine = memoryMachine();
  const runner: HarnessLiveDriver["evalDriver"]["runner"] = (a) => {
    machine.writeFile(join(a.cwd, "conformance.txt"), "written");
    return Promise.resolve({ code: 0, stdout: "" });
  };
  const port = liveRunPort({
    harness,
    live: { ...live, evalDriver: { ...live.evalDriver, runner } },
    place: {
      sandbox: { dangerouslyUnsandboxed: "conformance: no agent runs" },
    },
    defaults: {},
    host: undefined,
    machine,
  });
  await port.begin?.(1);
  return port.run({ prompt: "conformance" }, (run) =>
    Promise.resolve(silentRunProblems(run)),
  );
}

export async function runDriverConformance(
  adapter: HarnessAdapter,
): Promise<ConformanceResult> {
  if (!adapter.harnessTesting) return { ok: true, failures: [] };
  const driver = await adapter.harnessTestDriver();
  const live = await adapter.liveDriver();
  const failures = [
    ...versionProblems(adapter),
    ...capsProblems(adapter),
    ...worldProblems(driver),
    ...hookProblems(driver, "999.0.0"),
    ...extensionProblems(driver),
    ...evalProblems(live.evalDriver),
    ...(await kitPortProblems(adapter.name, live)),
  ];
  return { ok: failures.length === 0, failures };
}

/**
 * Throw if the adapter's harness-test driver fails conformance — drop this in
 * an adapter's test suite beside `assertAdapterConformance`. Internal until
 * #895 decides.
 *
 * @internal
 */
export async function assertDriverConformance(
  adapter: HarnessAdapter,
): Promise<void> {
  const r = await runDriverConformance(adapter);
  if (!r.ok)
    throw new Error(
      `Adapter "${adapter.name}" failed driver conformance:\n  - ${r.failures.join("\n  - ")}`,
    );
}
