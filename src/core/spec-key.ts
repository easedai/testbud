/**
 * How the spec encoder spells a key: in a refusal's path (`.key`, `["a b"]`,
 * `[2]`) and in the encoded JSON, where a key of the caller's own object is
 * escaped so it never reads as a tag the encoder writes.
 *
 * Pure.
 */

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** One path segment: `.key`, `["a b"]` or `[2]`. */
export function segment(key: string | number): string {
  if (typeof key === "number") return `[${String(key)}]`;
  return IDENTIFIER.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

/**
 * A key of the caller's own object as written: one starting with `$` gains a
 * `$`, so it never reads as a tag the encoder writes (`$regexp`, `$dir`,
 * `$code`, each with exactly one). {@link unescapedKey} undoes it.
 */
export const escapedKey = (key: string): string =>
  key.startsWith("$") ? `$${key}` : key;

/** A key of an encoded object as the caller wrote it: the inverse of the escape. */
export const unescapedKey = (key: string): string =>
  key.startsWith("$$") ? key.slice(1) : key;
