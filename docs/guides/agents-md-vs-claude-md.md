---
title: "AGENTS.md vs CLAUDE.md: which file Claude Code and Codex read"
description: "Claude Code reads AGENTS.md only when no CLAUDE.md is present. Codex reads AGENTS.md. Why Claude Code ignores yours, and one setup for both."
---

# AGENTS.md vs CLAUDE.md

Claude Code reads `CLAUDE.md`. Codex reads `AGENTS.md`. Since v2.1.277 Claude Code reads `AGENTS.md` too, but only when there is no `CLAUDE.md` in your working directory or above it. So in a repository with both files, Claude Code skips `AGENTS.md`, which is why it seems to ignore it.

The rules below are from Claude Code's [memory docs](https://code.claude.com/docs/en/memory) and Codex's [AGENTS.md guide](https://developers.openai.com/codex/guides/agents-md), read on 2026-09-21. Recheck them if your version is newer.

## Why does Claude Code ignore my AGENTS.md?

The switch is a presence test, not a merge. Claude Code skips your `AGENTS.md` when:

1. **A `CLAUDE.md` or `.claude/CLAUDE.md` exists** in your working directory or above it. Your `~/.claude/CLAUDE.md`, a managed `CLAUDE.md` and `.claude/rules/` files do not count. They load alongside `AGENTS.md`.
2. **You added a `CLAUDE.local.md`.** It counts too, and it is usually gitignored, so a teammate on the same commit still gets `AGENTS.md` and you do not.
3. **Your version or session cannot read it.** It takes v2.1.277 or later, and some sessions, such as on Amazon Bedrock or with telemetry disabled, cannot read it.

When nothing counts, Claude Code reads every `AGENTS.md` and `.claude/AGENTS.md` from your working directory upward at session start. It reads a subdirectory's `AGENTS.md` when it opens a file there with the Read tool and that subdirectory has none of the three `CLAUDE.md` files. `@path` imports expand, `claudeMdExcludes` applies, and subagents that skip project instructions skip these files too. It never reads `AGENTS.local.md`, `AGENTS.override.md` or anything under `.agents/`.

A setting under the built-in `agents-md` plugin's ID in `pluginConfigs` loads both files, but only in `~/.claude/settings.json`, a `--settings` file or managed settings, not in project or local settings, so one commit can load different instructions for two people.

## What does Codex read?

Codex walks from the project root down to your working directory, taking at most one file per directory: `AGENTS.override.md` first, then `AGENTS.md`, then any fallback names listed in `project_doc_fallback_filenames` in `.codex/config.toml`. It joins the files root first.

- Codex reads `CLAUDE.md` only if you list it as a fallback, and then only in a directory with no `AGENTS.md`.
- An `AGENTS.override.md` replaces the `AGENTS.md` beside it.
- Codex cuts the joined text at `project_doc_max_bytes` (32,768 by default) without telling you. testbud's check of that limit has [known gaps on Codex](../harnesses.md#every-known-gap-on-codex).
- Codex has no `@` import.

## How do I keep one file for both?

Keep the instructions in `AGENTS.md`, and add a `CLAUDE.md` that imports it:

```markdown
<!-- CLAUDE.md -->

@AGENTS.md
```

Codex reads `AGENTS.md`, and Claude Code loads it through the import. This also works before v2.1.277 and in sessions that cannot read `AGENTS.md`, where the vendor suggests it. Claude-only notes go below it.

An `@path` to a missing file loads nothing, silently. `npx testbud lint` checks every import in `CLAUDE.md`, `AGENTS.md`, `.claude/CLAUDE.md` and `.claude/rules/*.md` with [`instruction-import-resolves`](../rules/instruction-import-resolves.md). It also catches the one people miss: `@docs/Testing.md` for a file named `docs/testing.md` loads on macOS, whose file system ignores case, and loads nothing on Linux or in CI.

**Related:** [Checking instruction files](../checking/instruction-files.md) · [Claude skill not triggering?](claude-skill-not-triggering.md) · [How to test Claude skills](how-to-test-claude-skills.md)
