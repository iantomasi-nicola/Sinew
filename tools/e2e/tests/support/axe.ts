import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";

const require = createRequire(import.meta.url);

interface AxeResult {
  readonly id: string;
  readonly impact: string | null | undefined;
  readonly nodes: readonly { readonly target: readonly unknown[]; readonly failureSummary?: string }[];
}

declare global {
  interface Window {
    axe: { run: (context: Document, options: object) => Promise<{ violations: readonly AxeResult[] }> };
  }
}

/** Runs axe in the page. Not with a script tag: the security policy of the app refuses inline scripts, as it should. */
export const loadAxe = async (page: Page): Promise<void> => void (await page.evaluate(`${readFileSync(require.resolve("axe-core/axe.min.js"), "utf8")};undefined`));

/** The accessibility violations axe finds in the page as it is drawn now (colour contrast included, since this is a real browser). */
export async function axeViolations(page: Page): Promise<string[]> {
  // Axe blends a colour with the opacity of its ancestors: a sheet that is still fading in reads as a low contrast that is not there once it has settled.
  // Wait for the finite animations and transitions to end (an endless one, like a spinner, never ends and is not waited for).
  // The wait is bounded: Chromium does not always settle the `finished` promise of an animation on a pseudo-element (the check drawn
  // before a selected chip), and a hang there would hide the real result for the whole test timeout. The longest real one is 0.3 s.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          // Only animations on the document clock: one driven by a scroll position (the top bar's fade) ends when the page is scrolled, never by itself.
          .filter((a) => a.timeline instanceof DocumentTimeline && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]),
  );
  await loadAxe(page);
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {});
    return result.violations.map((v) => `${v.id} (${v.impact ?? "?"}): ${v.nodes.map((n) => `${n.target.join(" ")} ${n.failureSummary ?? ""}`).join(" | ")}`);
  });
}
