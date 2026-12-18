---
title: "AGENTS.md vs CLAUDE.md: which file Claude Code and Codex read"
description: "Claude Code reads AGENTS.md only when no CLAUDE.md is present, and Codex reads AGENTS.md. The exact load rules, why Claude Code ignores your AGENTS.md, and one setup for both."
---

# AGENTS.md vs CLAUDE.md

`CLAUDE.md` is Claude Code's instruction file. `AGENTS.md` is the cross-tool one that Codex and many other agents read. Since v2.1.277, Claude Code reads `AGENTS.md` too, but only when you have no `CLAUDE.md` in your working directory or above it. So in a repository with both files, Claude Code reads `CLAUDE.md` and skips `AGENTS.md`, while Codex reads `AGENTS.md`. That rule is the usual answer to "Claude Code ignores AGENTS.md".

The quotes below are from Claude Code's [memory docs](https://code.claude.com/docs/en/memory) and Codex's [AGENTS.md guide](https://developers.openai.com/codex/guides/agents-md), as testbud's harness adapters record them. Both pages were read on 2026-09-21. Check them again if your version is newer.

## What Claude Code reads

> Claude Code can read `AGENTS.md` as your project instructions, so a repository already set up for other coding agents works without adding a `CLAUDE.md`, an import, or a setting.

The switch between the two files is a presence test, not a merge:

> By default, Claude reads `AGENTS.md` only when you have no `CLAUDE.md` in your working directory or above it.

Which files count for that test, in the vendor's words:

- **Count, so Claude reads them instead of `AGENTS.md`**: a `CLAUDE.md`, `.claude/CLAUDE.md`, or `CLAUDE.local.md` in your working directory or any directory above it
- **Don't count, and keep loading alongside `AGENTS.md`**: your `~/.claude/CLAUDE.md`, your organization's managed `CLAUDE.md`, and `.claude/rules/` files

When none count, this is what Claude Code reads:

- **At session start**: every `AGENTS.md` and `.claude/AGENTS.md` in your working directory and the directories above it.
- **As Claude works in subdirectories**: a subdirectory's `AGENTS.md`, when Claude opens a file there with the Read tool and that subdirectory has none of the three `CLAUDE.md` files of its own
- **Inside each `AGENTS.md`**: `@path` imports are expanded, `claudeMdExcludes` patterns apply, and subagents that skip project instructions skip these files too
- **Not read**: `AGENTS.local.md`, `AGENTS.override.md`, or anything under a `.agents/` directory

### Three ways Claude Code skips an AGENTS.md you meant it to read

1. **A `CLAUDE.md` exists anywhere up the tree.** That includes `.claude/CLAUDE.md` and a parent directory's file.
2. **You added a `CLAUDE.local.md`.** The vendor spells this one out:

   > Because `CLAUDE.local.md` counts, adding one to keep your own uncommitted instructions in a project that relies on `AGENTS.md` stops Claude from reading `AGENTS.md` for you.

   The file is usually gitignored, so a teammate on the same commit still gets `AGENTS.md` and you do not.

3. **Your version or session cannot read it:**

   > Reading `AGENTS.md` directly requires Claude Code v2.1.277 or later. In some sessions, such as those on Amazon Bedrock or with telemetry disabled, Claude can't read `AGENTS.md`, so import it from a `CLAUDE.md` there instead.

A setting can make Claude Code load both families instead of one, but no file in the repository can turn it on:

> Add it under the built-in `agents-md` plugin's ID in `pluginConfigs`, in `~/.claude/settings.json`, a `--settings` file, or managed settings. Claude Code ignores it in project and local settings files.

So the same commit can load different instructions for two people, depending on their own settings.

## What Codex reads

Codex starts at the project root and walks down to your working directory, taking at most one file per directory. In each directory it checks `AGENTS.override.md` first, then `AGENTS.md`, then any fallback names the repository lists in `project_doc_fallback_filenames` in `.codex/config.toml`. The files are joined root first.

Three consequences:

- Codex does not read `CLAUDE.md` unless you list it as a fallback name, and even then only in a directory with no `AGENTS.md`.
- An `AGENTS.override.md` replaces the `AGENTS.md` beside it. It is not appended.
- Codex cuts the joined text at a byte limit, `project_doc_max_bytes` (32,768 by default), without telling you. testbud's check of that limit has [known gaps on Codex](../harnesses.md#every-known-gap-on-codex), such as an `AGENTS.md` shared by both harnesses being measured against Claude Code's limit only.

Codex has no `@` import, so a line like `@AGENTS.md` means nothing to it.

## One file for both

Keep the instructions in `AGENTS.md`, and add a `CLAUDE.md` that imports it:

```markdown
<!-- CLAUDE.md -->

@AGENTS.md
```

Codex reads `AGENTS.md` directly. Claude Code finds `CLAUDE.md`, which counts, so it skips its own `AGENTS.md` read and loads the file through the import instead. This works on versions before v2.1.277 and in the sessions that cannot read `AGENTS.md`, which is the setup the vendor suggests for them. You can add Claude-only notes below the import line.

If you drop `CLAUDE.md` and rely on the native read instead, remember that a personal `CLAUDE.local.md` switches it off for you.

## Check that the import resolves

An `@path` that names a missing file loads nothing, and Claude Code does not say so. `npx testbud lint` checks every import in a file Claude Code loads, with the rule [`instruction-import-resolves`](../rules/instruction-import-resolves.md):

```bash
npx testbud lint
```

```text
instruction-import-resolves (2):
  ✗ CLAUDE.md:3: @docs/style.md: imports docs/style.md, which does not exist, so the harness loads nothing for it.
  ✗ CLAUDE.md:4: @docs/Testing.md: imports docs/Testing.md, but the file is docs/testing.md — it loads on a case-insensitive file system (macOS) and not on Linux or in CI.
```

The second finding is the one people miss: a wrong letter case loads on a Mac and fails in CI. The rule reads `@` imports in `CLAUDE.md`, `AGENTS.md`, `.claude/CLAUDE.md` and `.claude/rules/*.md`, and finds nothing on Codex, which has no imports.

## Related

- [Checking instruction files](../checking/instruction-files.md): every check for `CLAUDE.md` and `AGENTS.md`, from static to a real-model eval.
- [Claude skill not triggering?](claude-skill-not-triggering.md) and [How to test Claude skills](how-to-test-claude-skills.md).
