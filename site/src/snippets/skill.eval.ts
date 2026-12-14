import { check, defineEval, measure } from "testbud";

// Abridged from the file the result
// below was measured with:
// examples/harness/
//   skill-trigger-rate.eval.mjs

// Asked for test-first work, does
// the model pick the TDD skill?
export default defineEval(
  measure.triggerRate({
    pluginDir: "./plugins/superpowers",
    // Skill bodies become stubs: this
    // scores the CHOICE, not the work.
    stubSkillBodies: true,
    // Ten phrasings of one request.
    prompts: [
      "Add an `isEven(n)` function to utils.js — write it test-first.",
      "Implement a stack class in stack.js. Use TDD.",
      // ...8 more
    ],
    // A hit: this skill was invoked.
    fired: check.skill("superpowers:test-driven-development"),
    // The report lists each missed prompt.
    trials: 3,
  }),
);
