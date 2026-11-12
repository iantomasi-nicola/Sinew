import type { Page } from "@playwright/test";

/*
  Measures that a picture cannot show, for any screen of the app (used by design-audit-corpo.spec.ts). Each returns a list of described
  problems; an empty list is a pass. Everything is read from the rendered page (computed style and boxes), never from the source.

    - sideEdge     the left edge of the page title, of every card and of every list at the first level of the page is the same,
                   and at the phone width equals the side padding token (16 px)
    - typeScale    every text size is one of the type tokens (11 13 14 15 16 18 22 26 44 px)
    - repeated     the same figure shown twice in one screen (Metric values)
    - clipped      text cut off (ellipsis or overflow) instead of wrapping
    - titleWraps   the page title takes more than one line
    - columnEdge   wide screens: first-level blocks sit in at most two columns
    - labelWraps   a label over a figure never wraps
    - sectionEdge  the titles of sections on the page all start at the same inset from the page title
    - cardGaps     the vertical gap between sister cards of one screen is a single value
*/
const TYPE_TOKENS_PX = [11, 13, 14, 15, 16, 18, 22, 26, 44];

export interface LayoutOptions {
  /** The live workout draws its figures from its own clamp()ed sizes on purpose: the type scale is not asked of it. */
  readonly typeScale?: boolean;
}

export async function layoutProblems(page: Page, options: LayoutOptions = {}): Promise<string[]> {
  return page.evaluate(({ scale, checkScale }) => {
    const out: string[] = [];
    const main = document.querySelector<HTMLElement>("main");
    if (main === null) return ["no <main>"];
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.checkVisibility();
    };
    const mainBox = main.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(main).paddingLeft);
    const h1 = main.querySelector("h1");
    const h1Left = h1 === null ? null : h1.getBoundingClientRect().left;
    const phone = window.innerWidth < 600;

    // sideEdge: first-level blocks of the page share the title's left edge.
    if (h1Left !== null && phone && Math.abs(h1Left - (mainBox.left + padding)) > 0.5) out.push(`sideEdge: title at ${String(Math.round(h1Left))} px, padding says ${String(Math.round(mainBox.left + padding))}`);
    const blocks = Array.from(main.querySelectorAll<HTMLElement>('[class*="_card_"], ul[class*="_list_"], [class*="_callout_"]')).filter((el) => visible(el) && el.closest("dialog") === null && el.parentElement?.closest('[class*="_card_"], [class*="_callout_"], [class*="_body_"]') == null);
    for (const el of blocks) {
      const left = el.getBoundingClientRect().left;
      if (h1Left !== null && Math.abs(left - h1Left) > 0.5 && phone) out.push(`sideEdge: «${(el.textContent ?? "").trim().slice(0, 24)}» (${el.tagName.toLowerCase()}, inside ${el.parentElement?.className.split(" ")[0] ?? ""}) at ${String(Math.round(left))} px, title at ${String(Math.round(h1Left))}`);
    }

    // columnEdge: on a wide screen the blocks sit in at most two columns.
    if (!phone && blocks.length > 0) {
      const edges = new Set(blocks.map((el) => Math.round(el.getBoundingClientRect().left)));
      if (edges.size > 2) out.push(`columnEdge: blocks start at ${[...edges].join(" / ")} px (more than two columns)`);
    }

    // labelWraps: a small label over a figure that takes two lines reads as a broken sentence.
    for (const el of Array.from(main.querySelectorAll<HTMLElement>('dt, [class*="_label_"]'))) {
      if (!visible(el) || el.closest("dialog") !== null || el.querySelector("input, select, textarea") !== null) continue;
      // The lines of the text itself (a label stretched by its grid row is taller than its text).
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size;
      if (lines > 1) out.push(`labelWraps: «${(el.textContent ?? "").trim().slice(0, 40)}» takes ${String(lines)} lines`);
    }

    // sectionEdge: titles of sections that sit on the page (not in a card, a sheet or an opened disclosure) all start at the same inset from the page title.
    const insets = new Set<number>();
    const titled: string[] = [];
    for (const el of Array.from(main.querySelectorAll<HTMLElement>("h2"))) {
      if (!visible(el) || h1Left === null || parseFloat(getComputedStyle(el).fontSize) !== 11 || el.closest('dialog, [class*="_card_"], [class*="_callout_"], [class*="_body_"], [class*="_panel_"]') !== null) continue;
      insets.add(Math.round(el.getBoundingClientRect().left - h1Left));
      titled.push(`«${(el.textContent ?? "").trim().slice(0, 20)}» ${String(Math.round(el.getBoundingClientRect().left - h1Left))}`);
    }
    if (insets.size > 1) out.push(`sectionEdge: section titles start ${[...insets].join(" / ")} px from the page title (${titled.join(", ")})`);

    // typeScale
    const seen = new Set<string>();
    for (const el of Array.from(main.querySelectorAll<HTMLElement>("*"))) {
      if (!visible(el) || !Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "")) continue;
      const size = Math.round(parseFloat(getComputedStyle(el).fontSize) * 100) / 100;
      if (checkScale && !scale.includes(size) && !seen.has(String(size))) {
        seen.add(String(size));
        out.push(`typeScale: ${String(size)} px on «${(el.textContent ?? "").trim().slice(0, 30)}»`);
      }
    }

    // repeated
    const figures = new Map<string, number>();
    for (const el of Array.from(main.querySelectorAll<HTMLElement>('[class*="_value_"]'))) {
      if (!visible(el) || el.closest("dialog, li") !== null) continue;
      const text = (el.textContent ?? "").trim();
      if (!/\d/.test(text) || text.length < 3) continue;
      figures.set(text, (figures.get(text) ?? 0) + 1);
    }
    for (const [text, n] of figures) if (n > 1) out.push(`repeated: «${text}» shown ${String(n)} times`);

    // clipped
    for (const el of Array.from(main.querySelectorAll<HTMLElement>("*"))) {
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1 || el.closest("svg") !== null) continue;
      const style = getComputedStyle(el);
      if ((style.textOverflow === "ellipsis" || style.overflowX === "hidden") && el.scrollWidth > el.clientWidth + 1 && (el.textContent ?? "").trim() !== "") out.push(`clipped: «${(el.textContent ?? "").trim().slice(0, 30)}»`);
    }

    // titleWraps
    if (h1 !== null) {
      const line = parseFloat(getComputedStyle(h1).lineHeight);
      if (!Number.isNaN(line) && h1.getBoundingClientRect().height > line * 1.5) out.push(`titleWraps: «${(h1.textContent ?? "").trim()}» takes ${String(Math.round(h1.getBoundingClientRect().height / line))} lines`);
    }

    // cardGaps
    const tops = blocks.filter((el) => el.matches('[class*="_card_"]')).map((el) => el.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    const gaps = new Set<number>();
    for (let i = 1; i < tops.length; i += 1) {
      const before = tops[i - 1];
      const after = tops[i];
      if (before === undefined || after === undefined) continue;
      const gap = Math.round(after.top - before.bottom);
      if (gap > 0 && gap < 60) gaps.add(gap);
    }
    if (gaps.size > 1) out.push(`cardGaps: sister cards are ${[...gaps].join(" / ")} px apart`);
    return out;
  }, { scale: TYPE_TOKENS_PX, checkScale: options.typeScale !== false });
}
