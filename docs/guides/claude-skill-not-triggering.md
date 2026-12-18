---
title: "Claude skill not triggering? Find the cause, then measure it"
description: "Why a Claude Code skill is not triggering, not showing up or not loading: the causes testbud lint finds with no model, and how to measure whether the skill fires."
---

# Claude skill not triggering? Find the cause, then measure it

A Claude skill that is not triggering has one of two problems. Either Claude Code never sees the skill, so it cannot pick it, or Claude sees it and picks something else. The first kind (a missing frontmatter fence, a folder in the wrong place, a description dropped from the skill listing) is in your files, and a static check finds it with no model. The second kind (a vague, bloated or duplicated description) can only be measured, by running a real model on prompts that should fire the skill.

Start with the free check, in the repository that holds the skill:

```bash
npx testbud lint
```

`lint` reads your skills and instruction files and runs nothing. `npx testbud audit` reads the same files and prints a graded report ([lint vs audit](../audit.md#audit-vs-lint-gate-vs-report)).

## Claude Code never sees the skill

These are the causes behind "Claude skill not showing up", "skills not loading" and "skill not found". The first four are testbud rules, and each rule page shows the exact finding.

### The opening `---` fence is missing

A `SKILL.md` that starts with `name:` instead of `---` loads as plain body text, so the skill has no name, no description and nothing to trigger on. [`skill-missing-fence`](../rules/skill-missing-fence.md) reports it:

```text
✗ my-skill: frontmatter key "name" on line 1 is missing the opening ---
  fence — the key loads as body text and the skill has no name, description,
  or trigger. Wrap the metadata block in --- … ---.
```

### The frontmatter is not valid YAML

Claude Code reads more than strict YAML, but it still drops a block with an unclosed quote, a plain value continued on the next line, a value ending in a colon, or a tab before a key. A dropped block takes every field with it, the description included. [`frontmatter-valid`](../rules/frontmatter-valid.md) tells a block Claude Code drops apart from one only strict parsers reject.

### The folder is in the wrong place

A skill of your own project lives in `.claude/skills/<name>/SKILL.md`. In a plugin, `skills/` sits at the plugin root, beside `.claude-plugin/`. Only `plugin.json` belongs inside `.claude-plugin/`. A `skills/` folder nested there is invisible to Claude Code. [`plugin-dir-layout`](../rules/plugin-dir-layout.md) flags it.

### The skill listing is over its budget

At session start Claude Code lists every skill with its description, within a character budget. Past the budget it drops skill descriptions, so some skills lose the text the model picks them by. testbud measures the listing against 6,000 characters on Claude Code: `floor(200,000 × 3 × skillListingBudgetFraction)`, where the fraction defaults to 0.01 and can be raised in `.claude/settings.json`. testbud counts only the repository's skills; your user-level and plugin skills share the same budget, so the real listing is larger. [`context-creep`](../rules/context-creep.md) reports it.

### The skill opts out of model invocation

A skill with `disable-model-invocation: true` runs only when you invoke its command. Claude never picks it on its own, by design.

## Claude sees the skill and picks something else

- **The description is missing or too short.** Without `description:`, Claude Code falls back to the first paragraph of the body, which is often a heading. `audit` scores a description under 20 characters as unable to trigger. See [`skill-frontmatter`](../rules/skill-frontmatter.md).
- **The description is too long.** The selector weighs the opening most, so past 500 characters the trigger is buried. See [`skill-description-budget`](../rules/skill-description-budget.md).
- **Two skills say the same thing.** When two model-invocable skills have near-identical descriptions, the model cannot tell them apart and the wrong one may fire. See [`description-overlap`](../rules/description-overlap.md).

A static check can say a description is usable. It cannot say the description fires: the model decides that at run time.

## Measure whether it fires

A trigger-rate eval sends prompts that should reach the skill (recall) and, optionally, prompts that should not (precision), and reports the rate across trials. It runs a real model through your own `claude` CLI, on your Claude subscription. This is trimmed from [`skill-trigger-rate.eval.mjs`](../../examples/harness/skill-trigger-rate.eval.mjs) in the testbud repository, an eval with a committed result lock that testbud's CI verifies without calling a model:

```js
import { fileURLToPath } from "node:url";
import { defineEval, check } from "testbud";

const pluginDir = fileURLToPath(new URL("./superpowers", import.meta.url));

export default defineEval({
  measureTriggerRate: {
    name: "superpowers-tdd-trigger-rate",
    pluginDir,
    stubSkillBodies: true, // trigger = frontmatter only
    prompts: [
      "Implement a stack class in stack.js. Use TDD.",
      "Fix the off-by-one in paginate(); add a regression test first.",
      "Add retry-with-backoff to the API client, tests leading.",
      // ...ten varied phrasings in the original
    ],
    fired: check.skill("superpowers:test-driven-development"),
    trials: 1,
  },
  assert: (report) => {
    if (report.n === 0) throw new Error("no runs executed");
  },
});
```

```bash
npx testbud eval skill-trigger-rate.eval.mjs
```

Its committed lock, recorded on 2026-09-09 on `sonnet` with 3 trials per prompt, reads 25 fires in 30 runs. Eight of the ten prompts fired every time. `Fix the off-by-one in paginate(); add a regression test first.` fired in none of its 3 runs, and `Add retry-with-backoff to the API client, tests leading.` in 1. A static check cannot find that gap. Only the per-prompt rate shows it. For new evals, the [`triggerRate`](../harness-testing.md#eval-measure-a-skill-fires-triggerrate) helper takes the same plugin, skill id and prompts.

Know its limits before you trust the number:

- **It stubs skill bodies**, so it measures the choice, not the work the skill does.
- **Each run starts in an empty working directory**, so a prompt about a file that does not exist is one the model is right to decline.
- **It runs on `sonnet` by default.** A cheaper model is not a safe floor: in a measurement on 2026-08-11, 3 of 84 prompts fired on haiku and not on sonnet.

If every prompt reads 0%, suspect the wiring first. The skill id must be namespaced as `<plugin>:<skill>`, and the plugin path must point at a directory with a plugin manifest ([details](../harness-testing.md#when-it-reports-0-on-everything-suspect-the-wiring-first)).

`npx testbud audit`, run in a terminal, can measure every model-invocable skill at once with generated prompts, after asking once for consent.

## Related

- [How to test Claude skills](how-to-test-claude-skills.md): the static check, the deterministic test and the eval, in order.
- [Checking skills](../checking/skills.md): every skill rule and API in one page.
