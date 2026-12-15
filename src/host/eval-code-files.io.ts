/**
 * Where the files an eval lock names are on this machine: the project root of
 * an eval file, a package's version, and the file behind each recorded code
 * key, a package found the way Node finds it. Read by
 * `src/host/eval-tracked.io.ts`.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as Schema from "effect/Schema";
import * as R from "remeda";

import { parsePackageKey } from "../core/eval-tracked.js";

const Version = Schema.Struct({ version: Schema.String });

/** `dir` and every directory above it, nearest first. */
function ancestors(dir: string): readonly string[] {
  const up = dirname(dir);
  return up === dir ? [dir] : [dir, ...ancestors(up)];
}

/** The nearest directory at or above `dir` holding a `package.json` or a `.git`. */
export function projectRoot(dir: string): string {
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

interface PendingPackage {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly inner: string;
}

/**
 * Where each recorded code key is on this machine. A project key is a path
 * from the root. A package key is found the way Node finds it: a
 * `node_modules/<name>` above a file already found (the project first, then
 * each package found), with the recorded version — repeated until nothing new
 * turns up, so a package reached only through another package is found too.
 */
export function codeFiles(
  keys: readonly string[],
  root: string,
): ReadonlyMap<string, string> {
  const project = keys
    .filter((key) => parsePackageKey(key) === undefined)
    .map((key) => [key, resolve(root, key)] as const);
  const packages = keys.flatMap((key) => {
    const pkg = parsePackageKey(key);
    return pkg === undefined ? [] : [{ key, ...pkg }];
  });
  const starts = [root, ...project.map(([, f]) => dirname(f))];
  return new Map([...project, ...findPackages(packages, starts)]);
}

/** Each pending package found from `starts`, then from the packages found, until none turns up. */
function findPackages(
  pending: readonly PendingPackage[],
  starts: readonly string[],
): readonly (readonly [string, string])[] {
  const found = pending.flatMap((p) => {
    const dir = findPackage(starts, p.name, p.version);
    return dir === undefined ? [] : [{ p, dir }];
  });
  if (found.length === 0) return [];
  const rest = pending.filter((p) => !found.some((f) => f.p === p));
  return [
    ...found.map(
      ({ p, dir }) => [p.key, join(dir, ...p.inner.split("/"))] as const,
    ),
    ...findPackages(rest, [...starts, ...found.map((f) => f.dir)]),
  ];
}

function findPackage(
  starts: readonly string[],
  name: string,
  version: string,
): string | undefined {
  const dir = R.unique(starts.flatMap(ancestors))
    .map((d) => join(d, "node_modules", ...name.split("/")))
    .find(
      (d) => existsSync(join(d, "package.json")) && versionOf(d) === version,
    );
  return dir === undefined ? undefined : realpathSync(dir);
}
