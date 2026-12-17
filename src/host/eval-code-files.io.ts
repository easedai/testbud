/**
 * Where the files an eval lock names are on this machine: the root its keys
 * are relative to, a package's version, the key of a resolved URL, and Node's
 * own resolver to make each recorded resolution again from where its importer
 * is now. Read by `src/host/eval-tracked.io.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as Schema from "effect/Schema";

import type { Resolver } from "../core/eval-imports.js";
import {
  packageAt,
  packageKey,
  projectKey,
  type ImportKind,
} from "../core/eval-tracked.js";

/** The prefix of a specifier the lock keeps from the project root instead of as written. */
const ROOT_MARK = "<root>/";

/** The absolute path a specifier names, or undefined for any other specifier. */
function absolutePathOf(specifier: string): string | undefined {
  if (specifier.startsWith("file:")) {
    try {
      return fileURLToPath(specifier);
    } catch {
      return undefined;
    }
  }
  return isAbsolute(specifier) ? specifier : undefined;
}

/**
 * A specifier as the lock keeps it: an absolute path or `file:` URL becomes
 * `<root>/` + its path from `root`, so no machine path reaches a lock and a
 * checkout at another path resolves it again; any other is kept as written.
 */
export function specifierKey(specifier: string, root: string): string {
  const path = absolutePathOf(specifier);
  return path === undefined ? specifier : ROOT_MARK + projectKey(path, root);
}

/** The specifier to resolve at `--check` for a kept one, under the root as it is now. */
export function specifierAt(
  key: string,
  kind: ImportKind,
  root: string,
): string {
  if (!key.startsWith(ROOT_MARK)) return key;
  const path = resolve(root, key.slice(ROOT_MARK.length));
  return kind === "import" ? pathToFileURL(path).href : path;
}

const Version = Schema.Struct({ version: Schema.String });

/** `dir` and every directory above it, nearest first. */
function ancestors(dir: string): readonly string[] {
  const up = dirname(dir);
  return up === dir ? [dir] : [dir, ...ancestors(up)];
}

/**
 * The root a lock's keys are relative to: the git top level when `dir` is in
 * a work tree, so a file elsewhere in the same repository has a key; else the
 * nearest directory at or above `dir` holding a `package.json` or a `.git`.
 */
export function projectRoot(dir: string): string {
  const git = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: dir,
    encoding: "utf8",
  });
  const top = git.status === 0 ? git.stdout.trim() : "";
  if (top !== "") return realpathSync(top);
  return (
    ancestors(dir).find(
      (d) => existsSync(join(d, "package.json")) || existsSync(join(d, ".git")),
    ) ?? dir
  );
}

/** A package's `version`, or `unknown` when its `package.json` has none. */
export function versionOf(pkgDir: string): string {
  try {
    const raw: unknown = JSON.parse(
      readFileSync(join(pkgDir, "package.json"), "utf8"),
    );
    return Schema.decodeUnknownSync(Version)(raw).version;
  } catch {
    return "unknown";
  }
}

/** The lock key of a resolved URL; a URL that is not a file is its own key. */
export function keyOfUrl(url: string, root: string): string {
  if (!url.startsWith("file:")) return url;
  const path = fileURLToPath(url);
  const pkg = packageAt(path);
  return pkg === undefined
    ? projectKey(path, root)
    : packageKey(pkg, versionOf(pkg.dir));
}

/**
 * Node's resolver from any importer: `import.meta.resolve` with a parent for
 * an `import` (through every registered hook, tsx's included), `require.resolve`
 * from the importer for a `require`. Undefined when this process cannot pass
 * a parent — `testbud eval` starts its children with the flag that allows it.
 */
export function nodeResolver(root: string): Resolver | undefined {
  if (!resolvesFromParent()) return undefined;
  return {
    resolve: (specifier, parentURL, kind) =>
      resolveFrom(specifierAt(specifier, kind, root), parentURL, kind),
    keyOf: (url) => keyOfUrl(url, root),
  };
}

/** Without its flag, Node ignores the parent and resolves from the caller: a wrong answer, not an error. */
function resolvesFromParent(): boolean {
  try {
    const probe = "file:///testbud-probe/";
    return import.meta.resolve("./p", `${probe}x.mjs`) === `${probe}p`;
  } catch {
    return false;
  }
}

/** A resolved URL, or undefined for a file that is not there: `import.meta.resolve` does not look. */
function existing(url: string): string | undefined {
  return url.startsWith("file:") && !existsSync(fileURLToPath(url))
    ? undefined
    : url;
}

function resolveFrom(
  specifier: string,
  parentURL: string,
  kind: ImportKind,
): string | undefined {
  try {
    if (kind === "import")
      return existing(import.meta.resolve(specifier, parentURL));
    const found = createRequire(parentURL).resolve(specifier);
    return isAbsolute(found) ? pathToFileURL(found).href : `node:${found}`;
  } catch {
    return undefined;
  }
}
