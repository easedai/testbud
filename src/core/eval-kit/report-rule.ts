/**
 * The REPORT RULE: a report is JSON whose numbers live inside statistics.
 *
 * At run time a number or a boolean outside a Stat is refused (the engine's
 * bill and a Stat's coverage excepted), so a value no `stat()` counted the
 * coverage of can never reach a gate. At the type level the same rule, plus
 * agent text, Maps, Sets and functions, is `Lockable<R>`, checked on the
 * report type after inference; `NotAny<R>` catches a report typed `any`, and
 * `Encodable<C>` a case that holds a function (a case encodes into the lock).
 * The guards look `GuardDepth` levels deep; past it the run-time checks decide.
 *
 * The provenance rule is the backstop for text DERIVED from the agent's (a
 * `.slice()`, a template): the type brand does not survive a derivation, so
 * a report string equal to one of the run's agent strings is refused.
 */
import type { Bill, UsageSummary } from "./bill.js";
import { isBill } from "./bill.js";
import type { GuardDepth } from "./gate-types.js";
import type { AgentText } from "./run.js";
import type { Stat } from "./stat.js";
import { isStat } from "./stat-store.js";

const childPath = (x: object, path: string, k: string): string =>
  Array.isArray(x) ? `${path}[]` : `${path}.${k}`;

/** The first number or boolean in `x` outside a Stat (the bill excepted), or undefined. */
export function bareNumberPath(
  x: unknown,
  path: string,
  depth = 0,
): string | undefined {
  if (typeof x === "number" || typeof x === "boolean") return path;
  if (
    typeof x !== "object" ||
    x === null ||
    isStat(x) ||
    isBill(x) ||
    depth > 64
  )
    return undefined;
  return Object.entries(x)
    .map(([k, v]) => bareNumberPath(v, childPath(x, path, k), depth + 1))
    .find((p) => p !== undefined);
}

const plainOf = (x: object): unknown => {
  if (!isStat(x)) return x;
  const toJSON: unknown = Reflect.get(x, "toJSON");
  return typeof toJSON === "function"
    ? Reflect.apply(toJSON, x, [])
    : undefined;
};

const agentLeaf = (
  x: string,
  path: string,
  agent: ReadonlySet<string>,
): string | undefined => (x !== "" && agent.has(x) ? path : undefined);

/** The first string in `x` that is one of the agent's own strings, or undefined. */
export function agentTextPath(
  x: unknown,
  path: string,
  agent: ReadonlySet<string>,
): string | undefined {
  if (typeof x === "string") return agentLeaf(x, path, agent);
  if (typeof x !== "object" || x === null || isBill(x)) return undefined;
  const inner = plainOf(x);
  if (typeof inner !== "object" || inner === null) return undefined;
  return Object.entries(inner)
    .map(([k, v]) => agentTextPath(v, childPath(inner, path, k), agent))
    .find((p) => p !== undefined);
}

/** `true` only for `any`. */
type IsAny<T> = 0 extends 1 & T ? true : false;
/** Keys a guard walks: number keys too (JSON writes `{ 0: x }`). */
type DataKey<T> = Extract<keyof T, string | number>;

type TopPath<
  R,
  P extends string,
  D extends readonly 0[],
  InStat extends boolean,
> = unknown extends R
  ? `${P} is unknown: give it a type (a report is checked for agent text and bare numbers)`
  : R extends AgentText
    ? P
    : R extends string | null | undefined
      ? never
      : R extends number | boolean
        ? InStat extends true
          ? never
          : `${P} is a number outside a Stat: build it with stat(meta, fn), which reads "unmeasured" when no run left evidence`
        : R extends bigint | symbol
          ? `${P} is not JSON data`
          : R extends Stat<infer T>
            ? ReportPath<T, `${P}.value`, [...D, 0], true>
            : R extends UsageSummary
              ? {
                  [K in Exclude<DataKey<R>, keyof Bill>]-?: ReportPath<
                    R[K],
                    `${P}.${K}`,
                    [...D, 0],
                    InStat
                  >;
                }[Exclude<DataKey<R>, keyof Bill>]
              : R extends
                    | ReadonlyMap<unknown, unknown>
                    | ReadonlySet<unknown>
                    | ((...a: readonly never[]) => unknown)
                ? `${P} is a Map, Set or function: a report is written as JSON`
                : R extends readonly (infer E)[]
                  ? ReportPath<E, `${P}[]`, [...D, 0], InStat>
                  : R extends object
                    ? {
                        [K in DataKey<R>]-?: ReportPath<
                          R[K],
                          `${P}.${K}`,
                          [...D, 0],
                          InStat
                        >;
                      }[DataKey<R>]
                    : never;

/** The path of the first value in a REPORT that cannot be gated or written, or never. */
export type ReportPath<
  R,
  P extends string = "report",
  D extends readonly 0[] = [],
  InStat extends boolean = false,
> = D["length"] extends GuardDepth
  ? never
  : D["length"] extends 0
    ? TopPath<R, P, D, InStat>
    : IsAny<R> extends true
      ? `${P} is typed any: give the report a type`
      : TopPath<R, P, D, InStat>;

/** F-bound for the report: `R extends Lockable<R>`. */
export type Lockable<R> = [ReportPath<R>] extends [never]
  ? unknown
  : { readonly reportCannotBeGated: ReportPath<R> };

/** `any` satisfies every constraint, so the eval's own parameter carries this check. */
export type NotAny<R> =
  IsAny<R> extends true
    ? {
        readonly reportIsAny: "type the report: a report typed any skips every guard";
      }
    : unknown;

type Leaf = string | number | boolean | null | undefined | RegExp;

/** The path of the first value in a case the lock encoder cannot encode (a function), or never. */
export type UnencodablePath<
  C,
  P extends string = "case",
  D extends readonly 0[] = [],
> = D["length"] extends GuardDepth
  ? never
  : unknown extends C
    ? never
    : C extends Leaf
      ? never
      : C extends (...a: readonly never[]) => unknown
        ? P
        : C extends readonly (infer E)[]
          ? UnencodablePath<E, `${P}[]`, [...D, 0]>
          : C extends object
            ? {
                [K in DataKey<C>]-?: UnencodablePath<
                  C[K],
                  `${P}.${K}`,
                  [...D, 0]
                >;
              }[DataKey<C>]
            : P;

/** F-bound for a case: `C extends Encodable<C>`. */
export type Encodable<C> = [UnencodablePath<C>] extends [never]
  ? unknown
  : { readonly caseHoldsUnencodable: UnencodablePath<C> };
