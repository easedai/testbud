// 🔴 PUBLIC ENTRY POINT `testbud/harness/claude-code` — every export here is a promise to users. The default for a
// symbol is INTERNAL. It is exported only if (a) a NAMED external consumer uses it, or (b) it is
// a deliberate extension point listed in STABILITY.md (the adapter kit is the example). "Might
// be useful" is neither. Review point: the diff of `api-surface/testbud-harness-claude-code.api.md`, which
// `npm run api:check` fails on.
/**
 * `testbud/harness/claude-code` — the Claude Code-specific harness pieces a *different*
 * harness would swap out: the plugin/repo loader (reads real Claude Code plugin
 * layouts) and the scriptable Anthropic Messages mock. Split from
 * the `testbud` root on purpose — the test API above is the stable surface; this
 * is the adapter, so a future `testbud/<other-harness>` can sit beside it.
 */
import type { PluginLayout } from "../../core/layout.js";
import {
  loadPlugin as loadPluginFromView,
  type LoadedPlugin,
} from "../../plugin-loader.js";
import { claudeCodeLayout } from "../../adapters/claude-code/layout.js";
import { diskView } from "../../host/disk-view.io.js";
import {
  assertNoCollision as noCollision,
  type SelectionReport,
} from "../../scan-behavioral.js";

// The adapter object is the door: its ports (`claudeCodeAdapter.layout`,
// `.dialect`, `.runtime`, `.hookProtocol`, `.modelMock`,
// `.harnessTestDriver()`) and Claude Code's tool catalog
// (`.builtinAgentTools`, `.sideEffectingTools`, `.unboundedTools`) are reached
// through it.
export {
  claudeCodeAdapter,
  type ClaudeCodeAdapter,
} from "../../adapters/claude-code/adapter.js";
export type { ClaudeCodeSkillOptions } from "../../adapters/claude-code/skill-fence.js";
export type { LoadedPlugin } from "../../plugin-loader.js";
// Named in LoadedPlugin.notLoaded: why a file or directory was not read.
export type { ReadFailure, ListFailure } from "../../core/file-view.js";
export type { ManifestPathProblem } from "../../manifest-surfaces.js";

/**
 * Load the real Claude Code harness at `pluginPath` (defaults to `claudeCodeLayout`).
 *
 * Composed here rather than re-exported: the loader reads through a file view,
 * and this entry is where the disk view is wired in.
 *
 * @public
 */
export function loadPlugin(
  pluginPath: string,
  layout: PluginLayout = claudeCodeLayout,
): LoadedPlugin {
  return loadPluginFromView(diskView(pluginPath), layout);
}
export {
  scriptModel,
  startMock,
  type TurnInfo,
  type MockHandle,
} from "../../mock-model.js";
// Claude Code's stream-json, parsed: the tool calls of a `transcript: true`
// run. A real-model run's whole result is `paid_claudeEvalDriver.parse`.
export { parseToolCalls, claudeAvailable } from "../../harness-test.js";
// Both spellings (relative and absolute `file_path`) of a Claude Code file-tool
// hook event, to feed `runHook` — the absolute one is what Claude Code sends.
export { fileToolEvents, type FileToolEventOptions } from "../../run-hook.js";
// The tool catalog as TYPES (the values are adapter fields).
export type {
  ClaudeCodeBuiltinTool,
  ClaudeCodeSideEffectingTool,
  ClaudeCodeReadOnlyTool,
  ClaudeCodeBoundedTool,
  ClaudeCodeUnboundedTool,
} from "../../adapters/claude-code/dialect.js";
// The typed builders: the same `experimental_agent` / `experimental_skill` as
// `testbud/spec`, plus a `purity` check against Claude Code's tool catalog.
export {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- kept so an existing import keeps compiling; the docs teach the typed builder from testbud/spec
  experimental_agent,
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- kept so an existing import keeps compiling; the docs teach the typed builder from testbud/spec
  experimental_skill,
  type ClaudeCodeToolVocabulary,
} from "../../adapters/claude-code/typed-spec.js";
// The skill-selection matrix: which of your skills a real model picks. It is
// RUN by an eval file (`defineEval({ measureSelectionMatrix: … })`, testbud#586);
// this door keeps the gate over its report and the report's types.
/**
 * Assert a plugin's skills don't hijack each other: the gate over the report of
 * the `measureSelectionMatrix` eval. With neither cap set it demands zero
 * collision; it throws when nothing was measured.
 *
 * @deprecated Spread `experimental_selectionMatrix` from `testbud/eval` into
 * `defineEval` and gate in its `assert`: `maxOffDiagonal` is
 * `r.collision.every((c) => c.atMost(max, (v) => v.rate))`, and
 * `maxPluginCollision` is `r.collisionRate.atMost(max, (v) => v.rate)`.
 * Deleted in the major that removes the older eval shape.
 * @public
 */
export const assertNoCollision: (
  report: SelectionReport,
  opts?: {
    readonly maxOffDiagonal?: number;
    readonly maxPluginCollision?: number;
  },
) => void = noCollision;
export type {
  SelectionReport,
  SkillSelectionStat,
  SelectionOptions,
  SelectionMatrixOptions,
  // Named in SelectionMatrixOptions.prompts.
  TriggerPromptSet,
  SkillPrompts,
} from "../../scan-behavioral.js";
