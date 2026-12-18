---
title: "How to test Claude skills: a static check, a test, then an eval"
description: "How to test and evaluate Claude Code skills in three steps, cheapest first: a static check that needs nothing, a deterministic test with no API key, and a real-model eval."
---

# How to test Claude skills

To test a Claude skill, check it in three steps, cheapest first. A static check reads the skill files and needs nothing. A deterministic test loads the skill in the real `claude` CLI against a scripted model and needs no API key. An eval runs a real model on your Claude subscription, and only an eval can tell you whether the skill fires and whether its output is right.

| step      | proves                                                                           | needs                                             |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1. static | the frontmatter parses, the description is present (20+ characters) and distinct | nothing                                           |
| 2. test   | the skill resolves in the real harness and stays inside its tools                | the `claude` CLI (no key); not available on Codex |
| 3. eval   | it fires on the right prompts, and its output, cost and actions hold up          | a real model                                      |

To pick the step for a question: if you can write the expected answer down, it is a test. If only a model can tell you, it is an eval. "This skill loads and calls only `Read`" is a test. "This skill fires on these ten prompts" is an eval.

## Step 1: static check

```bash
npx testbud lint    # the CI check: exits 2 on a finding at error
npx testbud audit   # the same files, as a graded report
```

Both read your files and run nothing. For skills they check that:

- `SKILL.md` opens with a `---` fence ([`skill-missing-fence`](../rules/skill-missing-fence.md)) and the block parses as YAML ([`frontmatter-valid`](../rules/frontmatter-valid.md));
- the skill has an explicit `name` and `description` ([`skill-frontmatter`](../rules/skill-frontmatter.md));
- no two model-invocable skills have near-identical descriptions ([`description-overlap`](../rules/description-overlap.md));
- the description is not so long the trigger is buried ([`skill-description-budget`](../rules/skill-description-budget.md));
- the skill listing loaded at session start fits Claude Code's budget ([`context-creep`](../rules/context-creep.md));
- the skill ships with a test or eval at all ([`untested-skill`](../rules/untested-skill.md)).

When a skill never fires, start here: [Claude skill not triggering?](claude-skill-not-triggering.md) walks each cause.

## Step 2: deterministic test, no model

`runHarnessTest` starts the real `claude` CLI with your skill loaded the way a real session loads it, and replaces the model with a script. The script says which tools the "model" calls, so the run is free and gives the same answer every time. This is adapted from two files testbud's CI runs with `npm run test:harness`, [`ship-a-feature.harness.mjs`](../../.claude/skills/ship-a-feature/ship-a-feature.harness.mjs) and [`plugin-cohesion.harness.mjs`](../../examples/harness/plugin-cohesion.harness.mjs):

```js
import { runHarnessTest, skip } from "testbud";
import {
  scriptModel,
  claudeAvailable,
  claudeCodeAdapter,
} from "testbud/harness/claude-code";

if (!claudeAvailable()) skip("`claude` CLI not found");

const r = await runHarnessTest(claudeCodeAdapter, {
  project: { files: {} },
  extensions: [{ kind: "plugin", dir: "." }],
  sandbox: { dangerouslyUnsandboxed: "my own plugin" },
  allowedTools: ["Skill", "Read"],
  prompt: "I am adding a new export.",
  model: scriptModel([
    { tool: "Skill", input: { skill: "my-plugin:my-skill" } },
    { text: "done" },
  ]),
});
try {
  const call = r.toolCalls.find((c) => c.name === "Skill");
  if (!call || call.isError)
    throw new Error(`my-skill never activated (${call?.resultText})`);
} finally {
  r.cleanup();
}
```

Save it as `my-skill.harness.mjs` beside the skill. `npx testbud test` runs every `*.harness.*` file in the repository:

```bash
npx testbud test
```

What this proves, and what it does not:

- **It proves the wiring.** The skill resolves in the real harness under its namespaced id, and the test fails if the `Skill` call errors. [`readSkillContract`](../api/testbud.md#check-a-skill-against-its-own-allowed-tools) adds checks that the skill stays inside its own `allowed-tools:`.
- **It never proves the skill fires.** The scripted model calls the `Skill` tool because the script says so, not because it chose the skill.
- **It needs the `claude` CLI**, but no API key. Without the CLI, `runHarnessTest` throws and `testbud test` reports a failure, which is why the sample calls `skip()` first: `testbud test` then prints the file as skipped and still exits `0`. Add `--no-skip` in a CI job that must run this tier. The test tier is not available on Codex.
- **A plugin runs confined.** testbud treats a plugin as foreign code and runs it in a sandbox. On Linux that needs `bubblewrap` and `socat`. For a plugin you trust, `sandbox: { dangerouslyUnsandboxed: "<why>" }` runs it without one. A skill of your own project (`project: { dir: "." }`) is covered in [Checking skills](../checking/skills.md#2-test-deterministic-no-model).

## Step 3: eval on a real model

An eval runs the real model several times and reports a rate, not a pass. It spends your Claude subscription, not a metered API key, so run it on purpose and judge the rate, never one run. Firing is the first question to ask of a skill, and testbud has an API for each of the others:

| Question                           | API                             |
| ---------------------------------- | ------------------------------- |
| Does it fire on the right prompts? | `triggerRate`                   |
| Is its output right?               | `abTest` + `score`              |
| What does it cost?                 | `cost()` + `usage()`            |
| Does it steal a sibling's prompts? | `measureSelectionMatrix`        |
| What does it try to do?            | `interceptTools` + `check.tool` |

Each row has a runnable example in [Checking skills](../checking/skills.md#3-eval-real-model). A full trigger-rate eval, with the rates it recorded on a real skill, is in [Claude skill not triggering?](claude-skill-not-triggering.md#measure-whether-it-fires).

Run an eval with:

```bash
npx testbud eval my-skill.eval.mjs
```

CI does not run the model. Instead, `npx testbud eval --update` on your machine records a small lock file, and `npx testbud eval --check` in CI verifies it with no model and no key. It fails when a prompt, the skill or the eval's options changed since the numbers were recorded ([locks](../eval-measurements.md#locks-and---check)).

## What to run where

- **Every commit:** `npx testbud lint` and `npx testbud test`. Both are free and give the same answer every time.
- **When a description or a prompt set changes:** the eval, on your machine, then commit the lock.
- **In CI, for evals:** `npx testbud eval --check`.

`npx testbud init` sets this up in a new repository: it installs the package and writes a starter `testbud.harness.ts` ([what it writes](../install.md#what-init-writes)).
