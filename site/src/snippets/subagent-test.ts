import { readFileSync } from "node:fs";
import { experimental_agent, experimental_assertAgentOk } from "testbud/spec";

// The subagent's result contract:
// what it hands back on success and
// on failure.
const implementer = experimental_agent.result(
  { files: "string[]", summary: "string" },
  { reason: "string", step: "string" },
);

// Its last reply, saved from a run.
const output = readFileSync("reply.txt", "utf8");

// Throws unless the reply ends with a
// valid ok block. No model judge, no
// tokens.
const ok = experimental_assertAgentOk(output, implementer);
console.log(ok.files);
