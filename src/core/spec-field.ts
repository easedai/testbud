/**
 * The declaration language of the eval lock's spec encoder
 * (`./spec-encode.ts`): what each field of a spec holds, or why it is left
 * out of the hash. A declaration is data, written with {@link vocab}, and
 * `FieldsOf<Spec>` makes the compiler fail when a spec gains a field its
 * declaration does not name.
 */
/** Why a field is left out of the hash. */
export type OmitReason =
  /** A sample size or pacing knob: more trials measure the same thing. */
  | "knob"
  /** Already in the lock's inputs view, by content (a directory, a stub). */
  | "covered"
  /** Where a run executes, not what it measures (the sandbox). */
  | "placement"
  /** The lock's own settings: its name, mode and directory. */
  | "lock-config"
  /** Prose printed with the report, read by no run. */
  | "note"
  /** Accepted by the type and read by nothing. */
  | "unread"
  /** Read when the verdict is printed, after the measurement. */
  | "verdict";

/** What one spec field holds, as the encoder reads it. */
export type SpecField =
  | { readonly kind: "text" }
  | { readonly kind: "number" }
  | { readonly kind: "bool" }
  /** Plain JSON-like data: objects, lists, strings, finite numbers, RegExps. */
  | { readonly kind: "data" }
  /** A directory path, encoded by its content hash ({@link SpecIO.dirHash}). */
  | { readonly kind: "dir" }
  /** A check (`src/check.ts`), encoded by its `toJSON`. */
  | { readonly kind: "check" }
  /** A check, or a function standing in for one. */
  | { readonly kind: "predicate" }
  /** A function whose body the lock tracks as code, not as a spec value. */
  | { readonly kind: "code" }
  /** A harness adapter, encoded by its name. */
  | { readonly kind: "harness" }
  | { readonly kind: "list"; readonly of: SpecField }
  | { readonly kind: "record"; readonly of: SpecField }
  | { readonly kind: "optional"; readonly of: SpecField }
  | {
      readonly kind: "struct";
      readonly fields: Readonly<Record<string, SpecField>>;
    }
  | { readonly kind: "omit"; readonly why: OmitReason };

/** A declaration for every key of `T`, so a new field cannot go undeclared. */
export type FieldsOf<T> = { readonly [K in keyof T]-?: SpecField };

/** The encoded form of a spec value. */
export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

/** The machine side of the encoder: a directory's content hash. */
export interface SpecIO {
  readonly dirHash: (path: string) => string;
}

/** A value the encoder cannot encode faithfully, and where it sits. */
export interface SpecRefusal {
  /** `spec.settings.limit`, `spec.fixture["a b.txt"]`, `spec.prompts[1]`. */
  readonly path: string;
  readonly why: string;
}

/** The builders a declaration is written with. */
export const vocab = {
  text: (): SpecField => ({ kind: "text" }),
  number: (): SpecField => ({ kind: "number" }),
  bool: (): SpecField => ({ kind: "bool" }),
  data: (): SpecField => ({ kind: "data" }),
  dir: (): SpecField => ({ kind: "dir" }),
  check: (): SpecField => ({ kind: "check" }),
  predicate: (): SpecField => ({ kind: "predicate" }),
  code: (): SpecField => ({ kind: "code" }),
  harness: (): SpecField => ({ kind: "harness" }),
  list: (of: SpecField): SpecField => ({ kind: "list", of }),
  record: (of: SpecField): SpecField => ({ kind: "record", of }),
  optional: (of: SpecField): SpecField => ({ kind: "optional", of }),
  struct: (fields: Readonly<Record<string, SpecField>>): SpecField => ({
    kind: "struct",
    fields,
  }),
  omit: (why: OmitReason): SpecField => ({ kind: "omit", why }),
};

/** A refusal as one line: `spec.settings.limit: NaN is not a finite number …`. */
export const specRefusalText = (r: SpecRefusal): string =>
  `${r.path}: ${r.why}`;

/** Where every refusal's path starts: the spec the encoder was handed (`./spec-encode.test.ts` binds the two). */
export const SPEC_ROOT = "spec";

/**
 * `r` named from `root` instead of {@link SPEC_ROOT}, for a value that is not a
 * spec (an eval's cases, its report).
 */
export const refusalAt = (r: SpecRefusal, root: string): SpecRefusal => ({
  ...r,
  path: root + r.path.slice(SPEC_ROOT.length),
});
