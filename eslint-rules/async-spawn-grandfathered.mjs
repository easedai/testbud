// Plain .mjs: eslint.config.mjs imports it, and the config is not compiled.
//
// An async child process is started by the host's one primitive, `runChild`
// (src/host/child-run.io.ts): it kills the child's whole group and cuts the
// pipes a grandchild still holds, so a run cannot outlive its deadline or its
// abort (testbud#1190, testbud#1285). These files started one themselves when
// the rule came in; they may keep it until they move onto `runChild`.
// The list only shrinks: remove a file once it no longer imports an async
// spawn, and never add one.
export const ASYNC_SPAWN_GRANDFATHERED = [
  "src/adapters/claude-code/run-scripts.ts",
  "src/cli-main.ts",
  "src/core/mcp.ts",
];
