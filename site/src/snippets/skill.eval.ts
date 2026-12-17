import { check } from "testbud";
import { defineEval } from "testbud/eval";

// Abridged from the file the result
// below was measured with:
// examples/harness/
//   skill-trigger-rate.eval.mjs

// Asked for test-first work, does
// the model pick the TDD skill?
export default defineEval({
  measureTriggerRate: {
    pluginDir: "./plugins/superpowers",
    stubSkillBodies: true,
    // Ten phrasings of one request.
    prompts: [
      "Fix the off-by-one in paginate(); add a regression test first.",
      "Add retry-with-backoff to the API client, tests leading.",
      // ...8 more
    ],
    // A hit: this skill was invoked.
    fired: check.skill("superpowers:test-driven-development"),
    trials: 3,
  },
});
