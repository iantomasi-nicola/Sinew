import type { Page } from "@playwright/test";

/*
  Measurements a picture cannot prove (design audit): the page's left edge and the title edges must agree between sister
  screens, type sizes must sit on the token scale, siblings of one list share a height, a figure is not written twice on one
  screen, nothing is cut off or left alone on a line. Every function returns plain sentences; an empty list means clean.
*/

export interface Edges {
  readonly h1: number;
  readonly sections: readonly number[];
  readonly blocks: readonly number[];
}

/** The type scale of the tokens, in px (eyebrow … display). Anything else on screen is a jump outside the scale. */
export const TYPE_SCALE = [11, 13, 14, 15, 16, 18, 22, 26, 44];

/** Left edges (px, rounded to 0.5) of the page title, the section titles and the top-level blocks (cards, lists) of the main column. */
export async function leftEdges(page: Page): Promise<Edges> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const round = (n: number): number => Math.round(n * 2) / 2;
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.closest("dialog") === null;
    };
    const h1 = main?.querySelector("h1");
    const inSurface = (el: Element): boolean => {
      for (let up = el.parentElement; up !== null && up !== main; up = up.parentElement) {
        const style = getComputedStyle(up);
        // A column of a two-column layout (the side panel of a Split, the editor's right column) has its own edge.
        if (style.display === "grid" && style.gridTemplateColumns.split(" ").length > 1) return true;
        if (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") return true;
      }
      return false;
    };
    const sections = Array.from(main?.querySelectorAll("section > div > h2") ?? []).filter((el) => visible(el) && !inSurface(el)).map((el) => round(el.getBoundingClientRect().left));
    // Nested = inside another surface (an ancestor with a background) or in the side column of a Split.
    const nested = (el: Element): boolean => {
      for (let up = el.parentElement; up !== null && up !== main; up = up.parentElement) {
        const style = getComputedStyle(up);
        // A column of a two-column layout (the side panel of a Split, the editor's right column) has its own edge.
        if (style.display === "grid" && style.gridTemplateColumns.split(" ").length > 1) return true;
        if (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") return true;
      }
      return false;
    };
    const blocks = Array.from(main?.querySelectorAll('[class*="_card_"], ul[class*="_list_"], details[class*="_disclosure_"]') ?? [])
      .filter((el) => visible(el) && !nested(el))
      .map((el) => round(el.getBoundingClientRect().left));
    return { h1: h1 === null || h1 === undefined ? -1 : round(h1.getBoundingClientRect().left), sections, blocks };
  });
}

/** Sister blocks of one screen share one left edge: the title, the section titles and the cards/lists. */
export function edgeProblems(edges: Edges): string[] {
  const out: string[] = [];
  const all = [...edges.sections.map((x) => ["section title", x] as const), ...edges.blocks.map((x) => ["block", x] as const)];
  for (const [what, x] of all) if (edges.h1 >= 0 && Math.abs(x - edges.h1) > 0.5) out.push(`${what} starts at ${String(x)} px, the page title at ${String(edges.h1)} px`);
  return Array.from(new Set(out));
}

/** Text whose computed size is not on the token scale. */
export async function offScaleText(page: Page): Promise<string[]> {
  return page.evaluate((scale: number[]) => {
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const el = node.parentElement;
      if (el === null || (node.textContent ?? "").trim() === "" || el.closest("dialog:not([open])") !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || ["SCRIPT", "STYLE"].includes(el.tagName)) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const px = Math.round(parseFloat(style.fontSize) * 100) / 100;
      if (!scale.some((s) => Math.abs(s - px) < 0.05)) out.add(`${String(px)} px «${(node.textContent ?? "").trim().slice(0, 30)}»`);
    }
    return Array.from(out);
  }, TYPE_SCALE);
}

/** Rows of one list that look alike but differ in height (single-line title, at most one line of note). */
export async function unevenRows(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const lines = (el: Element | null): number => (el === null ? 0 : Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    for (const list of Array.from(document.querySelectorAll("main ul"))) {
      if (list.closest("dialog") !== null) continue;
      // Rows with the same make-up (lines of title and note, same slots) must be equally tall.
      const groups = new Map<string, Map<number, string>>();
      for (const row of Array.from(list.children).filter((c) => c.tagName === "LI")) {
        const title = row.querySelector<HTMLElement>('[class*="_title_"]');
        if (title === null) continue;
        const detail = row.querySelector('[class*="_detail_"], [class*="_secondary_"], [class*="_subtitle_"]');
        const r = row.getBoundingClientRect();
        if (r.height === 0) continue;
        // Same text column height and same slots: then the rows must be equally tall.
        const text = title.parentElement?.getBoundingClientRect().height ?? 0;
        const key = `${String(Math.round(text))}/${String(lines(title))}/${String(lines(detail))}/${String(row.children.length)}/${String(row.querySelectorAll("button, a").length)}`;
        const heights = groups.get(key) ?? new Map<number, string>();
        heights.set(Math.round(r.height), (title.textContent ?? "").trim().slice(0, 24));
        groups.set(key, heights);
      }
      for (const heights of groups.values()) if (heights.size > 1) out.push(`alike rows of one list differ: ${Array.from(heights.entries()).map(([h, t]) => `${String(h)} px «${t}»`).join(", ")}`);
    }
    return out;
  });
}

/** Figures (a number with an optional unit) written more than once in the main column of one screen. */
export async function repeatedFigures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const seen = new Map<string, number>();
    const main = document.querySelector("main");
    if (main === null) return [];
    for (const el of Array.from(main.querySelectorAll("*"))) {
      if (el.children.length > 0 || el.closest("dialog") !== null || el.closest('[role="radiogroup"], time, kbd, li, table, svg, [role="grid"], [class*="_chart_"], [class*="_month_"], [class*="_cell_"]') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || !el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue;
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!/^[−+-]?\d[\d.,]*\s?(?:[a-zA-Zµ%€°/]{1,6})?$/.test(text)) continue;
      if (text.replace(/\D/g, "").length < 2 && !/[.,]/.test(text)) continue;
      seen.set(text, (seen.get(text) ?? 0) + 1);
    }
    return Array.from(seen.entries()).filter(([, n]) => n > 1).map(([t, n]) => `«${t}» appears ${String(n)} times`);
  });
}

/** Text cut off (ellipsis or hidden overflow), a control label on two lines, or a widow (one short word alone on the last line). */
export async function cutOrWrapped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *, dialog[open] *"))) {
      const r = el.getBoundingClientRect();
      // Visually hidden text (a 1 px box) is not on screen.
      if (r.width < 4 || r.height < 4) continue;
      const style = getComputedStyle(el);
      const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 36);
      const clips = style.overflowX !== "visible" || style.textOverflow === "ellipsis";
      if (clips && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0 && text !== "") out.push(`cut off: «${text}»`);
      if (/^(button|a)$/i.test(el.tagName) && /_(button|badge|chip)/.test(el.className.toString()) && el.children.length <= 2) {
        const line = parseFloat(style.lineHeight);
        const inner = r.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        if (!Number.isNaN(line) && inner > line * 1.6 && r.height > 44.5) out.push(`control wraps: «${text}» is ${String(Math.round(r.height))} px tall`);
      }
    }
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main p, main h1, main h2, main h3, main [class*="_title_"], dialog[open] p'))) {
      if (el.children.length > 0 || el.getBoundingClientRect().width === 0) continue;
      const node = el.firstChild;
      if (node === null || node.nodeType !== Node.TEXT_NODE) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = new Map<number, { left: number; right: number }>();
      for (const q of Array.from(range.getClientRects())) {
        const key = Math.round(q.top / 4);
        const cur = lines.get(key);
        lines.set(key, { left: Math.min(cur?.left ?? q.left, q.left), right: Math.max(cur?.right ?? q.right, q.right) });
      }
      if (lines.size < 2) continue;
      const ordered = Array.from(lines.entries()).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      const last = ordered[ordered.length - 1];
      const first = ordered[0];
      if (last === undefined || first === undefined) continue;
      const words = (node.textContent ?? "").trim().split(/[ \t\n]+/);
      const lastWord = words[words.length - 1] ?? "";
      if (last.right - last.left < (first.right - first.left) * 0.18 && lastWord.length <= 4 && words.length > 3) out.push(`widow «${lastWord}» in «${(node.textContent ?? "").trim().slice(0, 30)}»`);
    }
    return Array.from(new Set(out));
  });
}

/** The page title and its action(s) share one row without overlapping: the action never sits on top of the title. */
export async function headerProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const h1 = document.querySelector("main h1");
    const row = h1?.closest('[class*="_row_"]');
    const action = row?.querySelector('[class*="_action_"]');
    if (h1 === null || h1 === undefined || action === null || action === undefined) return [];
    const t = h1.getBoundingClientRect();
    const a = action.getBoundingClientRect();
    const out: string[] = [];
    if (a.left < t.right - 1 && a.right > t.left + 1 && a.top < t.bottom - 1 && a.bottom > t.top + 1) out.push("header action overlaps the title");
    return out;
  });
}

/** Shared buttons whose height is not the single token height (44 px). */
export async function oddButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main [class*="_button_"], dialog[open] [class*="_button_"]'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (Math.abs(r.height - 44) > 0.6) out.push(`button «${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}» is ${String(Math.round(r.height))} px tall`);
    }
    return out;
  });
}

/** At the phone width the page title starts at the side padding token; on a wide screen the first-level blocks sit in at most two columns. */
export async function columnProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const main = document.querySelector<HTMLElement>("main");
    if (main === null) return out;
    const h1 = main.querySelector("h1");
    if (window.innerWidth < 600) {
      const padding = main.getBoundingClientRect().left + parseFloat(getComputedStyle(main).paddingLeft);
      if (h1 !== null && Math.abs(h1.getBoundingClientRect().left - padding) > 0.5) out.push(`page title at ${String(Math.round(h1.getBoundingClientRect().left))} px, the side padding says ${String(Math.round(padding))} px`);
      return out;
    }
    const blocks = Array.from(main.querySelectorAll<HTMLElement>('[class*="_card_"], ul[class*="_list_"]')).filter(
      (el) => el.checkVisibility() && el.closest("dialog") === null && el.parentElement?.closest('[class*="_card_"], [class*="_callout_"], [class*="_body_"]') == null,
    );
    const edges = new Set(blocks.map((el) => Math.round(el.getBoundingClientRect().left)));
    if (edges.size > 2) out.push(`blocks start at ${[...edges].join(" / ")} px: more than two columns`);
    return out;
  });
}

/** The page title on one line, and the vertical gap between sister cards of one screen a single value. */
export async function titleAndGaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const main = document.querySelector<HTMLElement>("main");
    if (main === null) return out;
    const h1 = main.querySelector("h1");
    if (h1 !== null) {
      const line = parseFloat(getComputedStyle(h1).lineHeight);
      const height = h1.getBoundingClientRect().height;
      if (!Number.isNaN(line) && height > line * 1.5) out.push(`title «${(h1.textContent ?? "").trim()}» takes ${String(Math.round(height / line))} lines`);
    }
    const cards = Array.from(main.querySelectorAll<HTMLElement>('[class*="_card_"]'))
      .filter((el) => el.checkVisibility() && el.closest("dialog") === null && el.parentElement?.closest('[class*="_card_"], [class*="_callout_"], [class*="_body_"]') == null)
      .map((el) => el.getBoundingClientRect())
      .sort((a, b) => a.top - b.top);
    const gaps = new Set<number>();
    for (let i = 1; i < cards.length; i += 1) {
      const before = cards[i - 1];
      const after = cards[i];
      if (before === undefined || after === undefined) continue;
      const gap = Math.round(after.top - before.bottom);
      if (gap > 0 && gap < 60) gaps.add(gap);
    }
    if (gaps.size > 1) out.push(`sister cards are ${[...gaps].join(" / ")} px apart`);
    return out;
  });
}

/** A small label (a term or a label over a figure) whose text takes two lines reads as a broken sentence. */
export async function wrappedLabels(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main dt, main [class*="_label_"]'))) {
      if (!el.checkVisibility() || el.closest("dialog") !== null || el.querySelector("input, select, textarea") !== null) continue;
      // The lines of the text itself: a label stretched by its grid row is taller than its text.
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size;
      if (lines > 1) out.push(`label «${(el.textContent ?? "").trim().slice(0, 40)}» takes ${String(lines)} lines`);
    }
    return out;
  });
}

export interface LayoutOptions {
  /** The live workout draws its figures from its own clamp()ed sizes on purpose: the type scale is not asked of it. */
  readonly typeScale?: boolean;
}

/** Every measure of this module on the screen now shown, as one list of sentences (empty = clean): the one entry point of the design audits. */
export async function layoutProblems(page: Page, options: LayoutOptions = {}): Promise<string[]> {
  return [
    ...(await oddButtons(page)),
    ...(options.typeScale === false ? [] : (await offScaleText(page)).map((s) => `off-scale type ${s}`)),
    ...(await unevenRows(page)),
    ...(await repeatedFigures(page)).map((s) => `repeated figure ${s}`),
    ...(await cutOrWrapped(page)),
    ...(await headerProblems(page)),
    ...edgeProblems(await leftEdges(page)),
    ...(await columnProblems(page)),
    ...(await titleAndGaps(page)),
    ...(await wrappedLabels(page)),
  ];
}
