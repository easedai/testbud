/**
 * The resolutions an eval lock records, and their check. At `--update` every
 * resolution inside the eval's code closure becomes importer key + specifier
 * → target key ({@link importsOf}). At `--check` each is resolved again from
 * where its importer is NOW, starting at the eval file and following only
 * resolutions that still land on the recorded key ({@link resolvedNow}), so
 * where each package and module sits today is found the way Node finds it,
 * never by searching for a recorded name and version. Pure: the resolver and
 * the key of a URL are injected (`src/host/eval-code-files.io.ts`).
 */
import * as R from "remeda";

import {
  byText,
  type RecordedEdge,
  type RecordedFailure,
  type TrackedImport,
  type UnresolvedImport,
} from "./eval-tracked.js";

const idOf = (i: UnresolvedImport): string =>
  `${i.from}\u0000${i.kind}\u0000${i.specifier}`;

const byImport = (a: UnresolvedImport, b: UnresolvedImport): number =>
  byText(a.from, b.from) ||
  byText(a.kind, b.kind) ||
  byText(a.specifier, b.specifier);

/**
 * The failed resolutions among `failures` made from a closure file, keyed,
 * deduplicated and sorted; one the same importer later made succeed (a
 * retry, a fallback) is left out.
 */
export function unresolvedOf(
  run: {
    readonly failures: readonly RecordedFailure[];
    readonly edges: readonly RecordedEdge[];
  },
  closure: ReadonlySet<string>,
  keyOf: (url: string) => string,
): readonly UnresolvedImport[] {
  const { failures, edges } = run;
  const resolved = new Set(
    edges.map(([from, specifier, , kind]) =>
      idOf({ from: keyOf(from), specifier, kind }),
    ),
  );
  const failed: readonly UnresolvedImport[] = failures
    .filter(([from]) => closure.has(from))
    .map(([from, specifier, kind]) => ({ from: keyOf(from), specifier, kind }))
    .filter((i) => !resolved.has(idOf(i)));
  return [...new Map(failed.map((i) => [idOf(i), i])).values()].sort(byImport);
}

/** The resolutions among `edges` from one closure file to another, keyed, deduplicated and sorted. */
export function importsOf(
  edges: readonly RecordedEdge[],
  closure: ReadonlySet<string>,
  keyOf: (url: string) => string,
): readonly TrackedImport[] {
  const inside = edges.filter(
    ([from, , to]) => closure.has(from) && closure.has(to),
  );
  const keyed = R.uniqueBy(
    inside.map(([from, specifier, to, kind]) => ({
      from: keyOf(from),
      specifier,
      kind,
      to: keyOf(to),
    })),
    idOf,
  );
  return R.sort(keyed, byImport);
}

/** How `--check` resolves one recorded import from where its importer is now. */
export interface Resolver {
  /** The URL `specifier` resolves to from `parentURL`, or undefined when it no longer resolves. */
  readonly resolve: (
    specifier: string,
    parentURL: string,
    kind: TrackedImport["kind"],
  ) => string | undefined;
  /** The lock key of a resolved URL. */
  readonly keyOf: (url: string) => string;
}

/** Where each reached key is now, and one line per resolution that moved. */
export interface ResolvedNow {
  readonly urls: ReadonlyMap<string, string>;
  readonly moved: readonly string[];
}

type Step =
  | { readonly kind: "same"; readonly key: string; readonly url: string }
  | { readonly kind: "moved"; readonly line: string };

/**
 * Re-make every recorded resolution, breadth-first from the eval file
 * (`entry`): a resolution whose importer is reached is resolved from the
 * importer's URL now; one landing on another key, or on nothing, is a moved
 * line, and its target is not followed. A resolution that failed when
 * recorded and whose importer is reached is a moved line when it resolves now.
 */
export function resolvedNow(
  recorded: {
    readonly imports: readonly TrackedImport[];
    readonly unresolved: readonly UnresolvedImport[];
  },
  entry: { readonly key: string; readonly url: string },
  r: Resolver,
): ResolvedNow {
  const { imports, unresolved } = recorded;
  const byFrom = R.groupBy(imports, (i) => i.from);
  const walked = walk(
    (key, url) => (byFrom[key] ?? []).map((i) => step(i, url, r)),
    new Map([[entry.key, entry.url]]),
    [[entry.key, entry.url]],
  );
  return {
    urls: walked.urls,
    moved: [...walked.moved, ...resolvingNow(unresolved, walked.urls, r)],
  };
}

/** One line per failed resolution whose importer is reached and that resolves now. */
function resolvingNow(
  unresolved: readonly UnresolvedImport[],
  urls: ReadonlyMap<string, string>,
  r: Resolver,
): readonly string[] {
  return unresolved.flatMap((i) => {
    const parent = urls.get(i.from);
    const url =
      parent === undefined ? undefined : r.resolve(i.specifier, parent, i.kind);
    return url === undefined
      ? []
      : [
          `${i.kind} "${i.specifier}" from ${i.from}: resolves now, to ${r.keyOf(url)}; it did not when recorded`,
        ];
  });
}

function step(i: TrackedImport, parentURL: string, r: Resolver): Step {
  const url = r.resolve(i.specifier, parentURL, i.kind);
  const name = `${i.kind} "${i.specifier}" from ${i.from}`;
  if (url === undefined)
    return { kind: "moved", line: `${name}: no longer resolves` };
  const key = r.keyOf(url);
  return key === i.to
    ? { kind: "same", key, url }
    : { kind: "moved", line: `${name}: now ${key}, was ${i.to}` };
}

function walk(
  stepsOf: (key: string, url: string) => readonly Step[],
  urls: ReadonlyMap<string, string>,
  frontier: readonly (readonly [string, string])[],
): ResolvedNow {
  const steps = frontier.flatMap(([key, url]) => stepsOf(key, url));
  const fresh = R.uniqueBy(
    steps.flatMap((s) =>
      s.kind === "same" && !urls.has(s.key) ? [[s.key, s.url] as const] : [],
    ),
    ([key]) => key,
  );
  const moved = steps.flatMap((s) => (s.kind === "moved" ? [s.line] : []));
  if (fresh.length === 0) return { urls, moved };
  const next = walk(stepsOf, new Map([...urls, ...fresh]), fresh);
  return { urls: next.urls, moved: [...moved, ...next.moved] };
}
