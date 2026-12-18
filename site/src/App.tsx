import { Toaster } from "@/components/ui/toaster";
import { Hero } from "@/components/sections/Hero";
import { DemoAudit } from "@/components/sections/DemoAudit";
import { Tests } from "@/components/sections/Tests";
import { Evals } from "@/components/sections/Evals";
import { Start } from "@/components/sections/Start";
import { Footer } from "@/components/Footer";

/**
 * The landing page, top to bottom: five sections in one pattern (the `Section`
 * component), on bands that alternate white and zinc-50, light only.
 *
 *   Hero       — the problem and `npx testbud audit`; its audit/test/eval list
 *                is the page's table of contents, in this order. Right: the real
 *                terminal output the command prints on a small broken setup.
 *   DemoAudit  — `#try`: grade a public repo in the browser with the same
 *                engine; the input shows from the start, the featured repos are
 *                baked real reports, and one line points at `testbud lint` in CI.
 *   Tests      — `#tests`: a deterministic hook test and its real failure.
 *   Evals      — `#evals`: a real-model skill eval and its committed result.
 *   Start      — `#start`: the hero's command again, one sentence for your
 *                agent, and the questions people ask before running it.
 *
 * The footer is the one sitemap (guides by feature and by problem); no guide
 * list sits mid-page. Every command output on the page is captured from the
 * real CLI or read from a committed fixture; none is typed by hand.
 */
export function App() {
  return (
    <>
      <main className="min-h-screen">
        <Hero />
        <DemoAudit />
        <Tests />
        <Evals />
        <Start />
      </main>
      <Footer />
      <Toaster />
    </>
  );
}
