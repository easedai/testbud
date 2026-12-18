/**
 * The marker for a union that grows: `type X = Open<A | B>` is `A | B`, and it
 * promises that a minor release may add arms with a new tag. Code that reads
 * one keeps a `default` branch in its `switch`; code that builds one is not
 * affected. The add-only API gate reads the marker, so a release that drops
 * or changes an existing arm still counts as breaking.
 *
 * @public
 */
export type Open<T> = T;
