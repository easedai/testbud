/**
 * The eval RECORDER: preloaded with `node --import` into every child `testbud
 * eval` starts, before any other module, so the lock can name what an eval's
 * result depends on (`src/eval-lock-tracking.ts` reads what it records).
 *
 * It records three things, and only under `testbud eval --update`
 * (`TESTBUD_EVAL_LOCK=update`); any other run installs nothing:
 *
 * 1. EDGES — every `parentURL → url` the module resolver answers, through a
 *    synchronous `module.registerHooks` resolve hook. A resolve hook sees an
 *    edge even when the module was already loaded by testbud itself, which a
 *    load hook does not, and it must be in place before the first import, or
 *    the edges of testbud's own static imports into a module the eval also
 *    imports are never seen. Hence a preload, not a call in the eval program.
 * 2. READS — every path read through `node:fs`, with the files on the stack
 *    when it was read. The lock keeps a read only when the eval's own code is
 *    on that stack; module sources, `node_modules` and the rest are dropped
 *    there, not here.
 * 3. ENV — every environment variable name read, with the files on the stack.
 *    Only names the eval DECLARES are hashed into the lock; the rest are named
 *    in a warning, never stored as values.
 *
 * It imports nothing but Node built-ins: it runs before testbud is loaded and
 * must not load it. `module.registerHooks` is Node ≥ 22.15; on an older Node it
 * records `hooks: false` and `--update` refuses with the fix.
 */
import nodeFs from "node:fs";
import nodeModule from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import type { RecordedRun } from "./core/eval-tracked.js";
import { RECORDER_SLOT } from "./core/eval-recorder-slot.js";

const SELF = import.meta.url;

/** File URLs on the current stack, the recorder's own frames left out. */
function stackFiles(): Set<string> {
  const prepare = Error.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  const holder: { stack?: NodeJS.CallSite[] } = {};
  try {
    Error.stackTraceLimit = 40;
    Error.prepareStackTrace = (_e, sites): NodeJS.CallSite[] => sites;
    Error.captureStackTrace(holder, stackFiles);
    return new Set(
      (holder.stack ?? []).flatMap((site) => fileOf(site.getFileName())),
    );
  } finally {
    Error.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
}

/** A frame's file as a `file:` URL, or nothing for a built-in or eval'd frame. */
function fileOf(name: string | undefined | null): string[] {
  if (typeof name !== "string") return [];
  if (name.startsWith("file:")) return name === SELF ? [] : [name];
  return name.startsWith("/") ? [pathToFileURL(name).href] : [];
}

function note(into: Map<string, Set<string>>, key: string): void {
  const files = stackFiles();
  const seen = into.get(key);
  if (seen === undefined) into.set(key, files);
  else for (const f of files) seen.add(f);
}

/** The path an fs call names, or undefined for a file descriptor. */
function pathOf(target: unknown): string | undefined {
  if (typeof target === "string") return resolve(target);
  if (target instanceof URL) return fileURLToPath(target);
  if (Buffer.isBuffer(target)) return resolve(target.toString("utf8"));
  return undefined;
}

type Fn = (...args: unknown[]) => unknown;

/** Wrap `holder[name]` so each call records the path in its first argument. */
function recordFirstArg(
  holder: Record<string, unknown>,
  name: string,
  reads: Map<string, Set<string>>,
): void {
  const original = holder[name];
  if (typeof original !== "function") return;
  const fn = original as Fn;
  holder[name] = function (this: unknown, ...args: unknown[]): unknown {
    const path = pathOf(args[0]);
    if (path !== undefined) note(reads, path);
    return fn.apply(this, args);
  };
}

function patchFs(reads: Map<string, Set<string>>): void {
  const fs = nodeFs as unknown as Record<string, unknown>;
  for (const name of [
    "readFileSync",
    "readFile",
    "createReadStream",
    "openSync",
    "open",
  ])
    recordFirstArg(fs, name, reads);
  const promises = nodeFs.promises as unknown as Record<string, unknown>;
  for (const name of ["readFile", "open"])
    recordFirstArg(promises, name, reads);
  // ESM named imports of a built-in are bindings Node syncs only on request.
  nodeModule.syncBuiltinESMExports();
}

function proxyEnv(env: Map<string, Set<string>>): void {
  const real = process.env;
  process.env = new Proxy(real, {
    get(target, key): unknown {
      if (typeof key === "string") note(env, key);
      return Reflect.get(target, key);
    },
  });
}

function hookResolve(edges: [string, string][]): boolean {
  if (typeof nodeModule.registerHooks !== "function") return false;
  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      edges.push([context.parentURL ?? "", resolved.url]);
      return resolved;
    },
  });
  return true;
}

function install(): void {
  if (process.env["TESTBUD_EVAL_LOCK"] !== "update") return;
  const edges: [string, string][] = [];
  const state: RecordedRun = {
    hooks: hookResolve(edges),
    edges,
    reads: new Map(),
    env: new Map(),
  };
  patchFs(state.reads);
  proxyEnv(state.env);
  Reflect.set(globalThis, RECORDER_SLOT, state);
}

install();
