/**
 * The words "Fix first" prints (`src/audit-fix-brief.ts`): a fix says WHO it
 * is about as a count and a kind (agents, skills), never "units", and never
 * the leg jargon of the full message; a scope prefix goes only when the bare
 * names stay apart; a tool-name note or a dead tool name names the agent,
 * the tool and its replacement.
 */
import { describe, expect, it } from "vitest";
import {
  bareNames,
  deadToolBrief,
  termBrief,
  trifectaBrief,
  unitCount,
  type UnitKind,
} from "./audit-fix-brief.js";
import type { TrifectaFix } from "./core/trifecta-fix.js";

/** One fix of every kind, so a new kind without words shows up here too. */
const EVERY_FIX: readonly TrifectaFix[] = [
  { kind: "declare-tools" },
  { kind: "remove-shell", shell: "Bash" },
  { kind: "narrowed-still-counts", grants: ["Bash(curl:*)"], shell: "Bash" },
  { kind: "remove-a-tool" },
  { kind: "fix-yaml", field: "tools" },
  { kind: "drop-pre-approval", tools: ["Bash"] },
  { kind: "add-fence", leg: "exfil", deny: ["Bash"] },
  {
    kind: "extend-fence",
    declared: ["Write"],
    ignored: [],
    leg: "exfil",
    deny: ["Bash"],
  },
  { kind: "fork-agent-holds", agent: "worker", path: "agents/worker.md" },
  { kind: "fork-agent-open", agent: "worker", why: "missing" },
];

describe("unitCount says the kind, not units", () => {
  it.each<[readonly UnitKind[], string]>([
    [["subagent"], "1 agent"],
    [["subagent", "subagent"], "2 agents"],
    [["skill"], "1 skill"],
    [["skill", "subagent"], "2 skills and agents"],
  ])("%j → %s", (kinds, said) => {
    // Guards: "units" (or a wrong kind) reaching the first screen.
    expect(unitCount(kinds)).toBe(said);
  });
});

const WEB = { private: ["Read"], untrusted: ["WebFetch"], exfil: ["Bash"] };

describe("a trifecta fix reads as a plain sentence", () => {
  it.each(EVERY_FIX)("$kind", (fix) => {
    const kinds: readonly UnitKind[] = ["subagent", "subagent", "subagent"];
    const b = trifectaBrief({
      names: ["a", "b", "c"],
      kinds,
      fix,
      legs: WEB,
      edit: "the full edit",
    });
    // Guards: WHO is the count and the kind, first.
    expect(b.problem.startsWith("3 agents ")).toBe(true);
    // Guards: the full message's leg jargon leaking into the short form.
    expect(b.problem).not.toMatch(/\bunits?\b|takes untrusted|reads \(/);
    expect(b.edit).not.toBeNull();
  });

  it("agrees with one unit", () => {
    const b = trifectaBrief({
      names: ["a"],
      kinds: ["skill"],
      fix: { kind: "declare-tools" },
      legs: WEB,
      edit: "e",
    });
    // Guards: "1 skill inherit … they have" (no agreement with one unit).
    expect(b.problem).toMatch(/^1 skill inherits .* it has /);
  });
});

describe("bareNames drops a scope only when the bare names stay apart", () => {
  it("drops it when every bare name is unique", () => {
    // Guards: a scope prefix spending the screen when it tells nothing apart.
    expect(bareNames(["crypto:a", "crypto:b"])).toEqual(["a", "b"]);
  });
  it("keeps every scope when two bare names collide", () => {
    // Guards: two different agents printed as the same name.
    expect(bareNames(["x:review", "y:review"])).toEqual([
      "x:review",
      "y:review",
    ]);
  });
});

describe("a tool-name note names the agent, the tool and the replacement", () => {
  it("a retired tool with a replacement", () => {
    const b = termBrief({
      term: {
        unit: "team:meta",
        tool: "Old",
        verdict: "retired",
        replacedBy: "New",
      },
      units: ["team:meta"],
    });
    expect(b.problem).toContain("meta");
    expect(b.problem).toContain('"Old"');
    // Guards: the replacement lost from the short form.
    expect(b.edit).toBe('use "New"');
  });
  it("many agents are counted and listed", () => {
    const b = termBrief({
      term: { unit: "a", tool: "Old", verdict: "retired" },
      units: ["a", "b"],
    });
    expect(b.problem.startsWith("2 subagents ask")).toBe(true);
    expect(b.names).toEqual(["a", "b"]);
    expect(b.edit).toBe("remove it");
  });
});

describe("a dead tool name names the agent, the tool and the edit", () => {
  const issue = {
    tool: "Bassh",
    kind: "unknown",
    verdict: "unrecognised",
    suggestion: "Bash",
    severity: "scored",
    message: "the long message",
  } as const;
  it("a typo gets its near match as the edit", () => {
    const b = deadToolBrief("review:bot", issue);
    // Guards: the long message reaching the first screen instead of a short form.
    expect(b?.problem).toBe(
      'subagent bot asks for "Bassh", which is not a real tool',
    );
    expect(b?.edit).toBe('use "Bash"');
  });
  it("a name that is not dead keeps the full text", () => {
    // Guards: a conditional tool said as if it were dead.
    expect(
      deadToolBrief("bot", { ...issue, verdict: "conditional" }),
    ).toBeNull();
  });
});

describe("a trifecta brief names the tools the finding names", () => {
  it("names an MCP intake rather than calling it browsing", () => {
    const legs = {
      private: ["Read"],
      untrusted: ["mcp__github__get_issue"],
      exfil: ["mcp__slack__post_message"],
    };
    const b = trifectaBrief({
      names: ["a"],
      kinds: ["subagent"],
      fix: { kind: "remove-a-tool" },
      legs,
      edit: "e",
    });
    // Guards: a capability the agent lacks ("browse the web") stated as fact (Codex on #1218).
    expect(b.problem).not.toMatch(/browse/);
    expect(b.problem).toContain("mcp__github__get_issue");
    // Guards: an edit that names no tool to remove.
    expect(b.edit).toContain("mcp__slack__post_message");
  });

  it("keeps the fencing step for a skill's disallowed-tools YAML", () => {
    const say = (field: "tools" | "disallowed-tools") =>
      trifectaBrief({
        names: ["s"],
        kinds: ["skill"],
        fix: { kind: "fix-yaml", field },
        legs: WEB,
        edit: "e",
      }).edit;
    // Guards: "fix the YAML" alone, which can leave the skill unfenced (Codex on #1218).
    expect(say("disallowed-tools")).toMatch(/disallowed-tools/);
    // Guards: a fence step added where `tools:` is the rail.
    expect(say("tools")).not.toMatch(/disallowed-tools/);
  });
});
