/**
 * The conformance kit's check of `HarnessDialect.experimental_skillId`: every
 * registered adapter passes, and a spelling that gives a well-formed skill no
 * id, or spells two skills alike, is reported. Beside
 * `adapter-conformance.test.ts` rather than in it, which is at its size limit.
 */
import { expect, test } from "vitest";
import type { HarnessAdapter } from "./core/adapter.js";
import { runAdapterConformance } from "./adapter-conformance.js";
import { sharedSuite } from "./testing/harnesses.test-support.js";

const FIELD = "dialect.experimental_skillId";

/** The failures a given spelling draws, over the adapter's own dialect. */
function spellingFailures(
  adapter: HarnessAdapter,
  spell: HarnessAdapter["dialect"]["experimental_skillId"],
): readonly string[] {
  const spelled: HarnessAdapter = {
    ...adapter,
    dialect: { ...adapter.dialect, experimental_skillId: spell },
  };
  return runAdapterConformance(spelled).failures.filter((f) =>
    f.startsWith(FIELD),
  );
}

sharedSuite("a dialect's skill-id spelling names each skill", (adapter) => {
  test("the registered adapter passes", () => {
    expect(
      spellingFailures(adapter, adapter.dialect.experimental_skillId),
    ).toEqual([]);
  });

  test("an empty id, or two skills spelled alike, is reported", () => {
    // Guards: either would let a literal `check.skill` id be held to a list
    // that cannot tell a real fired skill from a wrong one.
    expect(spellingFailures(adapter, () => "")).toHaveLength(1);
    expect(spellingFailures(adapter, () => "same")).toHaveLength(1);
    expect(spellingFailures(adapter, undefined)).toEqual([]);
  });
});
