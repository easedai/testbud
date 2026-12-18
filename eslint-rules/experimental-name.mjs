/**
 * `local/experimental-name` — a symbol the source calls EXPERIMENTAL must SAY SO
 * IN ITS NAME.
 *
 * One sentence: an exported value is named `experimental_*`, tagged
 * `@experimental` and tagged `@beta` — all three or none; a stable one is
 * `@public`.
 *
 * It began as one direction (the tag implies the name). The other three were
 * added when the 14 `testbud/eval/score` and `testbud/eval/testing` exports
 * shipped as `@beta` with plain names: a release tag API Extractor reads said
 * "unstable" while the name every call site sees said "stable", and a rule that
 * only asked "tagged ⇒ named" could not see it. `@beta` is still the tag API
 * Extractor needs (it knows no `@experimental`), so it is DERIVED: each of the
 * three marks implies the other two (see `findings` below).
 *
 * WHY THIS EXISTS, measured. The prefix convention already existed —
 * `experimental_emitTool`, `experimental_parseEmitted`, `experimental_withServices`
 * were all named that way on purpose. It was written down nowhere and enforced by
 * nothing, so `skill()` shipped from `testbud/spec` under a stable name while
 * `docs/skills.md` opened with "**`skill()` is experimental**". Prose said one
 * thing, the API said the other — the exact defect class testbud exists to catch,
 * in testbud. A convention that is only a habit gets violated by the next author,
 * and the reader who trusts the NAME (the thing an editor autocompletes) never
 * reads the doc that would have warned them.
 *
 * WHAT IT SUBTRACTS: the ability to mark something experimental in one place and
 * stable in another. Experimentality is declared ONCE, in TSDoc, and the name is
 * checked against it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY AN ESLINT RULE AND NOT THE SCRIPT IT REPLACES
 *
 * This began as `scripts/check-experimental-naming.mjs`, a standalone pass over
 * regex-matched declaration lines, gated by `npm run experimental:check`. Two
 * things were wrong with that shape and only one of them was obvious.
 *
 * The obvious one: it hand-rolled a parser. `VALUE_DECL` was a regex against a
 * single line, so it could not see a declaration whose modifiers wrapped, and
 * `tagRe` walked backwards through lines guessing where the doc comment started.
 * ESLint hands us the AST and the attached comments. Same class as this repo's
 * own rule about parsing markdown with a parser instead of regexes: a hand-rolled
 * matcher over structured input is a deferred defect, and this one had already
 * shipped two — a tag with prose after it was invisible for a while (2 of 8
 * `@experimental` declarations and 31 of 39 `@internal` ones), and a bare opt-out
 * marker read as an explained one.
 *
 * The less obvious one, and the reason the port was blocked until now: the script
 * needed `api-surface/*.api.md` to decide what was PUBLIC, because internal
 * symbols were exempt. That exemption is what made it cross-file — and it also
 * contradicted the script's own stated rationale, that "the reader who trusts the
 * NAME never opens the doc". An internal reader is a reader. Dropping the
 * exemption removes the api reports from the equation entirely, and what is left
 * is jsdoc + name, both of which live in one file.
 *
 * 🔴 That drop was only SAFE after a separate change, and the order matters. The
 * six compiled-hook entry points used to be declared unprefixed and gain the
 * prefix at their re-export in `src/entries/hook.ts` — so at the declaration site, 14
 * tagged symbols looked like violations, and a per-file rule would have opened at
 * 14 false findings and been switched off within the day. The de-aliasing landed
 * first (one spelling per symbol, everywhere). Re-measured after it, on the whole
 * of `src/`, with no exemption at all: **22 tagged exported value declarations,
 * 0 without the prefix.** The rule turns on silent.
 *
 * THE THREE EXPORT PATHS, all covered — because a rule that policed one of them
 * while claiming to police exports would be worse than one honest about a narrow
 * scope: the overstatement is what stops anyone looking. Each was a separate hole
 * and each was found by a reviewer, not by me:
 *   1. `export const x` / `export function x`  — the declaration form;
 *   2. `export { x }` / `export { experimental_x as x }` — specifiers, including a
 *      tagged local declared separately (judged at `Program:exit`, since the export
 *      may legally precede the declaration);
 *   3. `export default function x() {}` — visited by a different node type entirely.
 *
 * ⚠️ The one case it cannot cover: an ANONYMOUS default (`export default () => {}`)
 * has no name to carry a marker. That is a limit of a name-based convention, not a
 * gap in this rule, and it is stated rather than left as unexplained silence.
 *
 * SCOPE: value declarations only (`function` / `const` / `let` / `var` / `class`).
 * Types and interfaces are out, deliberately and by measurement: the convention
 * only ever applied to callables, and the surface before the gate paired
 * `experimental_startServices` with a plain `ServiceSpec`, `ServiceHandle`,
 * `ContainerRuntime`. Pulling types in would have opened with 6 cosmetic renames
 * against 1 real finding, and a gate that arrives 86% noise is muted the same day.
 * A `@beta` TYPE is therefore fine under a plain name.
 *
 * MEASURED when the three new directions landed, on the whole of `src/`: 19
 * findings, all real — 14 `@beta` exports with plain names (the eval score and
 * testing helpers, promoted to `@public` in the same change), 4 `@experimental`
 * declarations without `@beta`, 1 overloaded function reported once per
 * signature (fixed: a name is judged once). 0 prefixed names without the tag.
 *
 * WHAT IT CANNOT SEE: a name re-exported from another module
 * (`export { x } from "./y.js"`) is judged at its declaration, in that file;
 * whether a name is exported by one ENTRY only is a cross-file fact, held by
 * scripts/export-gates.test.ts.
 *
 * A `@module` tag documents the FILE, not one symbol — a file-level
 * `@module testbud/eval (services)` must not condemn every export beneath it.
 *
 * OPT OUT on the declaration, with a reason on the SAME line:
 *   `testbud:experimental-name-ok <why>`
 * The same-line requirement is not fussiness: `\s+\S` is satisfied by a newline
 * plus the JSDoc continuation `*`, so a bare marker followed by any further tag
 * would read as "explained".
 */

import {
  TSDocConfiguration,
  TSDocParser,
  TSDocTagDefinition,
  TSDocTagSyntaxKind,
} from "@microsoft/tsdoc";

const PREFIX = "experimental_";
const ALLOW = /testbud:experimental-name-ok[^\S\n]+\S/;

/**
 * The doc comment is read by TSDoc's own parser, the one API Extractor reads
 * release tags with, so a tag counts here exactly when it counts there.
 *
 * That moves one case on purpose: a defined tag written bare inside a sentence
 * (`Was @beta until …`) IS a tag to TSDoc, and so to API Extractor. A sentence
 * that names a tag puts it in a code span or escapes it (`\@beta`).
 *
 * `@module` is TypeDoc's file-level tag, not a standard TSDoc one; it is
 * declared so a file's `@module` block parses as one and is recognised below.
 */
const tsdoc = (() => {
  const config = new TSDocConfiguration();
  config.addTagDefinition(
    new TSDocTagDefinition({
      tagName: "@module",
      syntaxKind: TSDocTagSyntaxKind.BlockTag,
    }),
  );
  return new TSDocParser(config);
})();

/** A `/** … *\/` comment's value (ESLint strips the delimiters), parsed. */
const parseDoc = (value) => tsdoc.parseString(`/*${value}*/`).docComment;

/** Whether a parsed doc carries a block tag named `name` (custom or standard). */
const hasBlock = (doc, name) =>
  doc.customBlocks.some((b) => b.blockTag.tagNameWithUpperCase === name);

/** What a declaration's own doc comment says, as the three facts judged here. */
const NO_TAGS = Object.freeze({
  experimental: false,
  beta: false,
  allow: false,
});

/**
 * Every identifier a binding target introduces, walking destructuring patterns.
 *
 * ⚠️ `export const { widget } = source` is a real export of a real name, and the
 * first version of this filtered to `id.type === "Identifier"` and returned
 * nothing for it — so a tagged callable shipped under a stable-looking name while
 * the rule claimed to cover exported `const`. Object patterns, array patterns,
 * defaults and rest elements all bind names; none of them are Identifiers at the
 * top.
 */
function bindingIds(target, out = []) {
  switch (target?.type) {
    case "Identifier":
      out.push(target);
      break;
    case "ObjectPattern":
      for (const prop of target.properties) {
        bindingIds(
          prop.type === "RestElement" ? prop.argument : prop.value,
          out,
        );
      }
      break;
    case "ArrayPattern":
      for (const el of target.elements) if (el) bindingIds(el, out);
      break;
    case "AssignmentPattern": // `{ widget = fallback }`
      bindingIds(target.left, out);
      break;
    case "RestElement":
      bindingIds(target.argument, out);
      break;
    default:
      break;
  }
  return out;
}

/**
 * The declared VALUE names of a statement, or [] if it declares no value.
 *
 * `TSDeclareFunction` is an overload signature (`export function f(a: A): X;`).
 * It declares the same name as the implementation below it, and it is where
 * the doc comment of an overloaded function lives — API Extractor reads the
 * first signature's — so its tags must count for the name.
 */
function declaredNames(node) {
  switch (node?.type) {
    case "FunctionDeclaration":
    case "ClassDeclaration":
    case "TSDeclareFunction":
      return node.id ? [node.id] : [];
    case "VariableDeclaration":
      return node.declarations.flatMap((d) => bindingIds(d.id));
    default:
      return [];
  }
}

/**
 * What the doc comment that documents `stmt` says.
 *
 * The doc is the LAST JSDoc block before the statement — the one TypeScript and
 * API Extractor attach to it — unless that block documents the FILE: a
 * `@module` block is about the module, not the symbol under it, so a file-level
 * `@module testbud/eval (services)` must not condemn every export beneath it.
 * The opt-out marker counts from any comment before the statement.
 */
function docOf(source, stmt) {
  const comments = source.getCommentsBefore(stmt);
  const blocks = comments.filter(
    (c) => c.type === "Block" && c.value.startsWith("*"),
  );
  const allow = comments.some((c) => ALLOW.test(c.value));
  const last = blocks.at(-1);
  if (!last) return { ...NO_TAGS, allow };
  const doc = parseDoc(last.value);
  if (hasBlock(doc, "@MODULE")) return { ...NO_TAGS, allow };
  return {
    experimental: doc.modifierTagSet.isExperimental(),
    beta: doc.modifierTagSet.isBeta(),
    allow,
  };
}

/** The union of two docs of one name (overload signatures, then the body). */
const merge = (a, b) => ({
  experimental: a.experimental || b.experimental,
  beta: a.beta || b.beta,
  allow: a.allow || b.allow,
});

/**
 * The findings for one exported value NAME whose declaration says `tags`.
 *
 * The three marks of an unstable export are one fact said three ways: the
 * `experimental_` NAME (what every call site sees), the `@experimental` tag
 * (what a reader of the doc sees) and `@beta` (the release tag API Extractor
 * reads; it knows no `@experimental`). Each must imply the other two, so each
 * direction is a finding of its own:
 *
 *   @experimental ⇒ prefix  `unprefixed` (or `exportedTaggedLocal`)
 *   prefix ⇒ @experimental  `untagged`
 *   @experimental ⇒ @beta   `notBeta`
 *   @beta ⇒ @experimental   `betaNotExperimental` (an unprefixed name)
 *
 * A prefixed name with `@beta` and no `@experimental` gets only `untagged`:
 * one finding per fix, and adding the tag is that fix.
 */
function findings(name, tags) {
  const prefixed = name.startsWith(PREFIX);
  const out = [];
  if (tags.experimental && !prefixed) out.push("unprefixed");
  if (prefixed && !tags.experimental) out.push("untagged");
  if (tags.beta && !tags.experimental && !prefixed)
    out.push("betaNotExperimental");
  if (tags.experimental && !tags.beta) out.push("notBeta");
  return out;
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "an exported value is named experimental_*, tagged @experimental and tagged @beta, all three or none",
    },
    schema: [],
    messages: {
      // `experimental_` is spelled literally rather than passed as data: a
      // placeholder for a constant is a placeholder someone can forget to fill,
      // and the first test written against this message did exactly that.
      unprefixed:
        "`{{name}}` is tagged @experimental but is not named `experimental_{{name}}`. " +
        "The tag warns a reader who opens the doc; the name warns the one who does not — " +
        "and that is most of them. Rename it, or opt out on the declaration with " +
        "`testbud:experimental-name-ok <reason>`.",
      untagged:
        "`{{name}}` is named `experimental_` but its declaration is not tagged @experimental. " +
        "The name and the tag say one thing: add `@experimental` and `@beta` to its doc " +
        "comment, or, if it is stable, drop the prefix and tag it `@public`.",
      betaNotExperimental:
        "`{{name}}` is tagged @beta but not @experimental, and its name carries no " +
        "`experimental_` prefix. An unstable export says so three ways (the prefix, " +
        "@experimental, @beta); a stable one is `@public`. Promote it to `@public`, or " +
        "rename it `experimental_{{name}}` and add `@experimental`.",
      notBeta:
        "`{{name}}` is tagged @experimental but not @beta. API Extractor reads only " +
        "release tags, so without @beta it publishes this export as whatever other " +
        "release tag it carries. Add `@beta` (and drop `@public`).",
      aliasedAway:
        "this re-export renames `{{local}}` to `{{exported}}`, stripping the " +
        "`experimental_` prefix. Consumers would then call an unstable API through " +
        "a stable-looking name — the exact defect the prefix exists to prevent, and " +
        "the one that made a marker survive at 0 of 5 call sites when it was done at " +
        "an import. Export the prefixed spelling, or, if this IS a deliberate " +
        "compatibility alias, say so with `@deprecated` on the specifier (or " +
        "`testbud:experimental-name-ok <reason>`).",
      // A separate message on purpose: nothing is being RENAMED here, so the
      // aliasing wording would read as nonsense ("renames `widget` to `widget`").
      // The defect is the same — an unstable callable reaching consumers under a
      // stable-looking name — but the author's fix is different: rename the
      // declaration, rather than stop aliasing at the export.
      exportedTaggedLocal:
        "`{{name}}` is tagged @experimental and is exported here, so it must be " +
        "named `experimental_{{name}}`. Declaring it without the prefix and " +
        "exporting it separately reaches consumers exactly as an aliased " +
        "re-export would — the declaration simply never had the marker to strip. " +
        "Rename the declaration, or opt out with " +
        "`testbud:experimental-name-ok <reason>`.",
    },
  },
  create(context) {
    const source = context.sourceCode;

    /**
     * MODULE-LEVEL declarations only, by name: what each one's doc says.
     *
     * 🔴 Module scope only, and this was a FALSE POSITIVE before — the worse
     * kind of defect for a rule wired at `error`. Matching by NAME alone, a
     * tagged local inside some function body poisoned the set, and an unrelated
     * top-level `widget` exported elsewhere in the file got reported. Walking
     * `Program.body` and nothing below it is the only place an `export { … }`
     * can be naming.
     *
     * Known and accepted: a `var` or function declared inside a top-level BLOCK
     * hoists to module scope and is not tracked here. That errs toward SILENCE,
     * which is the correct direction for a rule wired at `error` — a miss costs
     * a detection, a false positive costs the build.
     */
    const decls = new Map();
    const record = (id, doc) =>
      decls.set(id.name, merge(decls.get(id.name) ?? NO_TAGS, doc));

    /**
     * Every exported name this file declares, judged once the whole file is
     * read: `export { widget }` may legally PRECEDE the declaration it names,
     * and an overloaded function's doc sits on its first signature, not on the
     * body that is exported last.
     *
     * `viaSpecifier` marks a name exported by a separate statement
     * (`export { widget }`, `export default widget`), whose `@experimental`
     * finding reads differently: nothing in that statement is unprefixed, the
     * declaration it names is.
     */
    const exported = [];

    const reportAt = (node, messageId, name) =>
      context.report({ node, messageId, data: { name } });

    const sameLineAllow = (node) =>
      ALLOW.test(source.lines[node.loc.start.line - 1] ?? "");

    /**
     * `export { x }` / `export { experimental_x as x } from "…"`.
     *
     * 🔴 THIS USED TO BE A BARE `return`, and that was a hole in the middle of
     * the rule's own thesis: a barrel that re-exports `experimental_widget as
     * widget` hands consumers a stable-looking name for an unstable API —
     * measured at 0 of 5 call sites surviving when the same trick was done at
     * an import. A deliberate compatibility alias is legitimate (the whole
     * point of a deprecation window is to export the old spelling for one
     * major); it carries `@deprecated` on the specifier, which is both the
     * opt-out and the documentation.
     *
     * `export { x } from "./y.js"` has a source, so its local is another
     * module's name and never ours: its tags are judged at its declaration.
     */
    function specifiers(stmt) {
      for (const spec of stmt.specifiers ?? []) {
        if (spec.type !== "ExportSpecifier") continue;
        const local = spec.local.name ?? spec.local.value;
        const name = spec.exported.name ?? spec.exported.value;
        if (typeof local !== "string" || typeof name !== "string") continue;
        const near = source.getCommentsBefore(spec);
        const deprecated = near.some(
          (c) =>
            c.type === "Block" &&
            c.value.startsWith("*") &&
            parseDoc(c.value).deprecatedBlock !== undefined,
        );
        if (deprecated || near.some((c) => ALLOW.test(c.value))) continue;
        if (sameLineAllow(spec)) continue;
        if (local.startsWith(PREFIX) && !name.startsWith(PREFIX)) {
          context.report({
            node: spec,
            messageId: "aliasedAway",
            data: { local, exported: name },
          });
          continue;
        }
        if (stmt.source || name === "default") continue;
        exported.push({ node: spec, name, local, viaSpecifier: true });
      }
    }

    /**
     * `export default function widget() {}` — the THIRD export path, visited by
     * a different node type entirely, and the third hole found in this rule by
     * the same reviewer. `export default widget;` names a declaration made
     * elsewhere (FOUND BY THE CORPUS, #170), so it is recorded like a specifier.
     *
     * ⚠️ An ANONYMOUS default (`export default () => {}`) has no name to carry a
     * marker. That is a limit of a name-based convention, not a gap in this
     * rule, and it is stated rather than left as unexplained silence.
     */
    function exportDefault(stmt) {
      const d = stmt.declaration;
      if (d?.type === "Identifier") {
        exported.push({
          node: d,
          name: d.name,
          local: d.name,
          viaSpecifier: true,
        });
        return;
      }
      for (const id of declaredNames(d)) {
        record(id, docOf(source, stmt));
        exported.push({
          node: id,
          name: id.name,
          local: id.name,
          viaSpecifier: false,
        });
      }
    }

    function statement(stmt) {
      switch (stmt.type) {
        case "ExportNamedDeclaration":
          if (!stmt.declaration) return specifiers(stmt);
          for (const id of declaredNames(stmt.declaration)) {
            record(id, docOf(source, stmt));
            exported.push({
              node: id,
              name: id.name,
              local: id.name,
              viaSpecifier: false,
            });
          }
          return undefined;
        case "ExportDefaultDeclaration":
          return exportDefault(stmt);
        default:
          for (const id of declaredNames(stmt)) record(id, docOf(source, stmt));
          return undefined;
      }
    }

    function judge(e) {
      const tags = decls.get(e.local);
      // A specifier naming nothing declared here re-exports an import: its
      // declaration, and the tags on it, live in another file.
      if (!tags || tags.allow || sameLineAllow(e.node)) return;
      for (const id of findings(e.name, tags)) {
        const messageId =
          id === "unprefixed" && e.viaSpecifier ? "exportedTaggedLocal" : id;
        reportAt(e.node, messageId, e.name);
      }
    }

    return {
      Program(program) {
        for (const stmt of program.body) statement(stmt);
        // An overloaded function is exported once per signature; it is one
        // name with one doc, so it is judged once.
        const declared = new Set();
        for (const e of exported) {
          if (!e.viaSpecifier && declared.has(e.name)) continue;
          if (!e.viaSpecifier) declared.add(e.name);
          judge(e);
        }
      },
    };
  },
};
