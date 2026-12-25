import { expect, test, type Page } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";
import { urls } from "./support/routes";

/*
  SNW-5200 / SNW-5307: the fixed shell (top bar and bottom navigation, which a11y-text-200 leaves out because they float over the page)
  and the segmented controls, at 320 px with the text at 200% and at 100%, and at 390 px with the text at 200%, on EVERY route (SAMPLES included):
    - the top bar stays one row (it may not eat a third of a phone);
    - the labels of the bottom navigation never overlap each other and never lose letters (they may scroll sideways on their own strip);
    - every destination is a target of at least 44 px;
    - the words of a segmented control stay inside their own segment, and two segments never overlap.

    E2E_PORT=5711 pnpm --filter @sinew/e2e test shell-320 --trace off --project phone --workers 1
*/

async function ready(page: Page): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(150);
}

interface Facts {
  readonly topHeight: number;
  readonly topLimit: number;
  readonly navProblems: string[];
  readonly segmentProblems: string[];
}

/** Everything is measured in the page: boxes of the bars, the boxes of the words (a Range over the text), and the segments. */
function measure(page: Page): Promise<Facts> {
  return page.evaluate(() => {
    const textBox = (el: Element): DOMRect => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    /** The lines a text node is drawn on: a word without a space on two lines was broken in its middle. */
    const lineCount = (el: Element): number => {
      let most = 0;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (!/\S/.test(node.textContent ?? "") || /\s/.test((node.textContent ?? "").trim())) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        most = Math.max(most, new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top))).size);
      }
      return most;
    };
    const overlap = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const top = document.querySelector("header");
    const topHeight = top === null ? 0 : top.getBoundingClientRect().height;

    const navProblems: string[] = [];
    const nav = document.querySelector<HTMLElement>("nav[aria-label]:has(> div ~ ul), body > div > nav");
    const links = nav === null ? [] : Array.from(nav.querySelectorAll<HTMLElement>(":scope > ul > li > a")).filter((a) => a.getBoundingClientRect().width > 0);
    const navVisible = nav !== null && getComputedStyle(nav).display !== "none";
    if (navVisible) {
      const labels = links.map((a) => ({ a, label: a.querySelector<HTMLElement>("span:last-child") }));
      for (const { a, label } of labels) {
        const box = a.getBoundingClientRect();
        if (label === null) continue;
        // A strip that scrolls on its own keeps items whole: the clip is the strip's edge, not the item's.
        if (label.scrollWidth > label.clientWidth + 1 && getComputedStyle(label).textOverflow !== "ellipsis") navProblems.push(`«${label.textContent ?? ""}» overflows its own box`);
        const text = textBox(label);
        if (text.width > box.width + 1) navProblems.push(`«${label.textContent ?? ""}» wider than its destination (${String(Math.round(text.width))}/${String(Math.round(box.width))})`);
        if (box.height < 43.5 || box.width < 43.5) navProblems.push(`«${label.textContent ?? ""}» target ${String(Math.round(box.width))}x${String(Math.round(box.height))}`);
        if (getComputedStyle(label).textOverflow === "ellipsis" && a.getAttribute("title") === null && a.getAttribute("aria-label") === null) navProblems.push(`«${label.textContent ?? ""}» ellipsis without a full name`);
      }
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          const x = labels[i];
          const y = labels[j];
          if (x?.label && y?.label && overlap(textBox(x.label), textBox(y.label))) navProblems.push(`«${x.label.textContent ?? ""}» over «${y.label.textContent ?? ""}»`);
          if (x && y && overlap(x.a.getBoundingClientRect(), y.a.getBoundingClientRect())) navProblems.push(`destination «${x.label?.textContent ?? ""}» box over «${y.label?.textContent ?? ""}»`);
        }
      }
    }

    const segmentProblems: string[] = [];
    const segments = Array.from(document.querySelectorAll<HTMLElement>("label:has(> input[type=radio])")).filter((l) => l.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }));
    for (const s of segments) {
      const box = s.getBoundingClientRect();
      const text = textBox(s);
      if (text.width > 0 && (text.left < box.left - 1 || text.right > box.right + 1)) segmentProblems.push(`«${(s.textContent ?? "").trim()}» sticks out of its segment`);
      // A one-word label drawn on two lines was broken in the middle of the word.
      const label = (s.textContent ?? "").trim();
      if (lineCount(s) > 1) segmentProblems.push(`«${label}» is broken in the middle of the word`);
    }
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const x = segments[i];
        const y = segments[j];
        if (x && y && overlap(textBox(x), textBox(y))) segmentProblems.push(`«${(x.textContent ?? "").trim()}» over «${(y.textContent ?? "").trim()}»`);
      }
    }
    return { topHeight, topLimit: rem * 3.5, navProblems: navProblems.slice(0, 4), segmentProblems: segmentProblems.slice(0, 4) };
  });
}

for (const [width, zoom] of [[320, "200%"], [390, "200%"], [320, ""], [390, ""]] as const) {
  test(`shell at ${String(width)} px${zoom === "" ? "" : ` and ${zoom} text`}: one-row top bar, navigation labels apart, segments whole`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "the width is set here; one project is enough");
    test.setTimeout(900_000);
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await page.setViewportSize({ width, height: 844 });
    const problems: string[] = [];
    let seenTop = 0;
    for (const url of urls()) {
      await page.goto(url);
      await ready(page);
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), zoom);
      await page.waitForTimeout(100);
      const facts = await measure(page);
      seenTop = Math.max(seenTop, facts.topHeight);
      if (facts.topHeight > facts.topLimit) problems.push(`${url}: top bar ${String(Math.round(facts.topHeight))} px (limit ${String(Math.round(facts.topLimit))})`);
      for (const p of facts.navProblems) problems.push(`${url}: navigation ${p}`);
      for (const p of facts.segmentProblems) problems.push(`${url}: segmented ${p}`);
      await page.evaluate(() => (document.documentElement.style.fontSize = ""));
    }
    expect(problems).toEqual([]);
    expect(seenTop).toBeGreaterThan(0);
  });
}
