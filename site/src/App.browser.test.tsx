/**
 * The landing page's structure. Contract: the hero's audit/test/eval list is
 * the page's table of contents, so each entry links to a section that exists,
 * in the order the sections appear; and every section states one H2.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { App } from "./App";

afterEach(cleanup);

describe("the landing page", () => {
  it("lists its sections in the hero in page order", () => {
    const { container } = render(<App />);
    const toc = [...container.querySelectorAll("header dl a")].map(
      (a) => a.getAttribute("href") ?? "",
    );
    // Guards: a list that matches nothing and passes while checking nothing.
    expect(toc.length).toBeGreaterThan(0);
    const sections = [...container.querySelectorAll("main > section")].map(
      (s) => `#${s.id}`,
    );
    // Guards: a hero entry pointing at a section that is gone, or at one that
    // comes before the previous entry's (the demo once sat after Tests and
    // Evals while the hero listed audit first).
    expect(sections.filter((id) => toc.includes(id))).toEqual(toc);
  });

  it("gives every section exactly one H2", () => {
    const { container } = render(<App />);
    const sections = [...container.querySelectorAll("main > section")];
    expect(sections.length).toBeGreaterThan(0);
    // Guards: a section with a second heading level of its own, or none.
    for (const s of sections)
      expect([s.id, s.querySelectorAll("h2").length]).toEqual([s.id, 1]);
    // Guards: a guides block mid-page; the footer is the one sitemap.
    expect(
      screen.getByRole("navigation", { name: "Site map" }).closest("main"),
    ).toBeNull();
  });
});
