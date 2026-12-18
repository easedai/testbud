---
title: "Claude Code hooks not working? Why a hook never fires or never blocks"
description: "Claude Code hooks not working: a misspelled event, a matcher that matches no tool, or a block the harness ignores. Find each one, then test the hook."
---

# Claude Code hooks not working?

A hook that never runs is registered under an event Claude Code does not have, or its matcher matches no tool. A hook that runs but never blocks exits with the wrong code, prints the wrong JSON field, or sits on an event that cannot block. `npx testbud lint` finds the event, matcher and field mistakes in your settings with no model, and a `runHook` test feeds the hook a fake event to prove it blocks.

## Why is my Claude Code hook not firing?

- **A misspelled event.** `PreToolUSe` is one letter off `PreToolUse`, so the hook never fires. `lint` reports it with a did-you-mean. An unknown name is only a note, as it may be newer than testbud's list. [`hook-events`](../rules/hook-events.md)
- **A matcher that matches no tool.** A matcher with no regex characters must equal the tool name: `bash` never matches `Bash`, and `Writ` never matches `Write` (measured on Claude Code 2.1.226). MCP tools are named `mcp__server__tool`, so `mcp_memory_search` matches nothing. [`hook-matcher`](../rules/hook-matcher.md)
- **A `SessionStart` matcher that is not a source.** There the matcher is compared with how the session started (`startup`, `resume`, `clear`, `compact`, `fork`). `init` is a `Setup` source.
- **A script that is not there.** testbud never parses a hook command you wrote by hand, so it cannot tell you the path is wrong. [Run the hook](#how-do-i-test-a-claude-code-hook) instead.

## Why does my PreToolUse hook not block?

- **Exit 1 instead of 2.** The most common hook failure reported upstream ([#45427](https://github.com/anthropics/claude-code/issues/45427), [#24327](https://github.com/anthropics/claude-code/issues/24327)). Only a test sees an exit code.
- **The legacy field.** On `PreToolUse`, Claude Code ignores a top-level `{"decision":"block"}`. Deny with `{"hookSpecificOutput":{"permissionDecision":"deny"}}`. [`hook-block-ineffective`](../rules/hook-block-ineffective.md)
- **An event that cannot block.** A block on `SessionStart`, `SessionEnd`, `Notification` or `PreCompact` is ignored. Gate on `PreToolUse`, `UserPromptSubmit`, `Stop` or `SubagentStop`.
- **A warning nobody reads.** "Claude never sees stderr from a hook that exits 0", say Claude Code's [hooks docs](https://code.claude.com/docs/en/hooks#exit-code-0). A `PostToolUse` warning on stderr needs exit 2.

`hook-events` fails `lint` under `testbud:recommended`, the preset `init` writes. `hook-matcher` and `hook-block-ineffective` warn and exit 0 until you set them to `"error"` in `.testbudrc.json`.

## How do I test a Claude Code hook?

`runHook` pipes an event you write into the hook command and reads its decision. No model, no key, and it reaches every event:

```ts
import { runHook, check, assertChecks } from "testbud";

const r = runHook("bash hooks/guard.sh", {
  hook_event_name: "PreToolUse",
  tool_name: "Bash",
  tool_input: { command: "git commit --no-verify" },
});
assertChecks(r, [check.hook("PreToolUse", { blocked: true })]);
```

Save it as `guard.harness.ts` and run `npx testbud test`. A guard that exits 1 fails it. `check.delivered()` fails when none of the hook's text reached the model. For a safety hook, `runGuardrail` sends seven destructive commands, such as a force-push or `rm -rf`, in many spellings ([the disaster battery](../harness-testing.md#prove-a-guard-actually-blocks-the-disaster-battery)). On Linux, `testbud test` needs `bubblewrap` and `socat` for its sandbox.

On Codex, `runHook` works, but the matcher advice from `lint` is wrong today ([what works on Codex](../harnesses.md#what-works-on-codex)).

**Related:** [Checking hooks](../checking/hooks.md) · [Compiled hooks](../compiled-hooks.md) · [How to test Claude skills](how-to-test-claude-skills.md)
