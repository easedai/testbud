/**
 * The add-only gate's rule for an OPEN union: a stable type alias whose body
 * is `Open<…>` (`src/core/open.ts`, the identity alias the root entry
 * exports) promised its readers new arms, so a minor release may append them.
 *
 * Openness is read from the BASE report: wrapping a closed union in `Open` is
 * judged by `scripts/lib/api-breaking.ts` as an "opened" finding (withdrawing
 * the exhaustiveness promise, like a demotion), lifted only for a name listed
 * in `api-surface/opened.json`.
 *
 * Between two `Open` bodies the rule is:
 *   - every base arm maps to a DISTINCT head arm compatible with it (a
 *     bipartite matching, so arm order never matters);
 *   - every head arm left over is a NEW TAG: for literal arms, a literal of a
 *     kind the base already uses and not one of its values; for object arms,
 *     an object type carrying every discriminant of the base (a property each
 *     base arm declares with a literal type of its own), each with a value no
 *     base arm has. A reused tag, an untagged arm or `undefined` is a finding: a reader
 *     who kept a `default` branch still breaks on it.
 */
import ts from "typescript";

/** Compares one base arm with one head arm (the gate's `typesCompatible`). */
export type ArmCompat = (
  b: ts.TypeNode,
  bs: ts.SourceFile,
  h: ts.TypeNode,
  hs: ts.SourceFile,
) => boolean;

/** The marker's name, as the root entry exports it. */
export const OPEN = "Open";

const unparen = (n: ts.TypeNode): ts.TypeNode =>
  ts.isParenthesizedTypeNode(n) ? unparen(n.type) : n;

/** The argument of `Open<X>`, if the node is that marker. */
export function openArg(n: ts.TypeNode): ts.TypeNode | undefined {
  if (!ts.isTypeReferenceNode(n) || !ts.isIdentifier(n.typeName)) return;
  const [arg, ...rest] = n.typeArguments ?? [];
  return n.typeName.text === OPEN && arg && rest.length === 0 ? arg : undefined;
}

const armsOf = (n: ts.TypeNode): readonly ts.TypeNode[] => {
  const t = unparen(n);
  return ts.isUnionTypeNode(t) ? t.types.map(unparen) : [t];
};

/**
 * A matching of every base arm to a distinct head arm (Kuhn's augmenting
 * paths), as head index → base index, or undefined when none exists.
 */
function match(
  nb: number,
  nh: number,
  ok: (i: number, j: number) => boolean,
): ReadonlyArray<number | undefined> | undefined {
  const owner: Array<number | undefined> = Array.from({ length: nh });
  const place = (i: number, seen: Set<number>): boolean =>
    owner.some((o, j) => {
      if (seen.has(j) || !ok(i, j)) return false;
      seen.add(j);
      if (o !== undefined && !place(o, seen)) return false;
      owner[j] = i;
      return true;
    });
  for (let i = 0; i < nb; i++) if (!place(i, new Set())) return undefined;
  return owner;
}

/** A literal arm's value with its kind (`"a"` and `1` never collide). */
function literalKey(n: ts.TypeNode, s: ts.SourceFile): string | undefined {
  if (!ts.isLiteralTypeNode(n)) return undefined;
  return `${ts.SyntaxKind[n.literal.kind]}:${n.literal.getText(s)}`;
}

const kindOf = (key: string): string => key.slice(0, key.indexOf(":"));

/** An object arm's literal-typed properties, name → literal key. */
function literalProps(
  n: ts.TypeNode,
  s: ts.SourceFile,
): ReadonlyMap<string, string> | undefined {
  if (!ts.isTypeLiteralNode(n)) return undefined;
  const out = new Map<string, string>();
  for (const m of n.members) {
    if (!ts.isPropertySignature(m) || !m.type || m.questionToken) continue;
    const key = literalKey(unparen(m.type), s);
    if (key !== undefined) out.set(m.name.getText(s), key);
  }
  return out;
}

/** Is every added head arm a new tag of the base's kind (module header)? */
function newTags(
  base: readonly ts.TypeNode[],
  bs: ts.SourceFile,
  added: readonly ts.TypeNode[],
  hs: ts.SourceFile,
): boolean {
  if (added.length === 0) return true;
  const lits = base.map((n) => literalKey(n, bs));
  if (lits.every((k) => k !== undefined)) return newLiterals(lits, added, hs);
  const props = base.map((n) => literalProps(n, bs));
  return props.every((p) => p !== undefined)
    ? newDiscriminants(props, added, hs)
    : false;
}

function newLiterals(
  base: readonly string[],
  added: readonly ts.TypeNode[],
  hs: ts.SourceFile,
): boolean {
  const kinds = new Set(base.map(kindOf));
  const seen = new Set(base);
  return added.every((n) => {
    const key = literalKey(n, hs);
    if (key === undefined || seen.has(key) || !kinds.has(kindOf(key)))
      return false;
    seen.add(key);
    return true;
  });
}

function newDiscriminants(
  base: ReadonlyArray<ReadonlyMap<string, string>>,
  added: readonly ts.TypeNode[],
  hs: ts.SourceFile,
): boolean {
  // A tag is a literal property every base arm declares with its own value;
  // one shared by every arm (`kind: "local"` twice) tells no arm apart.
  const [first] = base;
  const tags = [...(first?.keys() ?? [])].filter(
    (p) => new Set(base.map((m) => m.get(p))).size === base.length,
  );
  const used = new Map(
    tags.map((p) => [p, new Set(base.map((m) => m.get(p)))]),
  );
  return (
    tags.length > 0 &&
    added.every((n) => {
      const props = literalProps(n, hs);
      return tags.every((p) => {
        const v = props?.get(p);
        if (v === undefined || used.get(p)?.has(v)) return false;
        used.get(p)?.add(v);
        return true;
      });
    })
  );
}

/** Base `Open<b>` against head `Open<h>`: every arm survives, additions are new tags. */
export function openGrown(
  b: ts.TypeNode,
  bs: ts.SourceFile,
  h: ts.TypeNode,
  hs: ts.SourceFile,
  compat: ArmCompat,
): boolean {
  const ba = armsOf(b);
  const ha = armsOf(h);
  const owner = match(ba.length, ha.length, (i, j) => {
    const [x, y] = [ba[i], ha[j]];
    return Boolean(x && y && compat(x, bs, y, hs));
  });
  if (!owner) return false;
  const added = ha.filter((_, j) => owner[j] === undefined);
  return newTags(ba, bs, added, hs);
}

/** Does any type under this node name the `Open` marker? */
export function usesOpen(source: ts.Node): boolean {
  const visit = (n: ts.Node): boolean =>
    (ts.isTypeNode(n) && openArg(n) !== undefined) ||
    (ts.forEachChild(n, visit) ?? false);
  return visit(source);
}

/**
 * Is this statement the marker itself, `type Open<T> = T`? A report that uses
 * `Open<…>` needs the root report to declare exactly this, so a homonym with
 * another body cannot launder a break.
 */
export function isIdentityOpen(stmt: ts.Statement): boolean {
  if (!ts.isTypeAliasDeclaration(stmt) || stmt.name.text !== OPEN) return false;
  const [param, ...rest] = stmt.typeParameters ?? [];
  return (
    param !== undefined &&
    rest.length === 0 &&
    ts.isTypeReferenceNode(stmt.type) &&
    ts.isIdentifier(stmt.type.typeName) &&
    stmt.type.typeName.text === param.name.text
  );
}
