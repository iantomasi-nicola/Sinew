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
        if ((style.display === "grid" && style.gridTemplateColumns.split(" ").length > 1) || style.columnCount !== "auto" || /_split(Master|Detail)_/.test(String(up.className))) return true;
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
        if ((style.display === "grid" && style.gridTemplateColumns.split(" ").length > 1) || style.columnCount !== "auto" || /_split(Master|Detail)_/.test(String(up.className))) return true;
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
      // Text inside an SVG is sized in user units of its viewBox, not in CSS pixels, so its computed size is no measure of what is drawn:
      // the charts have their own measure of the rendered size (ux-polish-4.spec.ts).
      if (r.width === 0 || r.height === 0 || ["SCRIPT", "STYLE"].includes(el.tagName) || el.closest("svg") !== null) continue;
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
      // A list in several columns stretches each row to its neighbour on the same line: heights then follow the partner, not the row.
      if (getComputedStyle(list).gridTemplateColumns.split(" ").length > 1) continue;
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

/** The tiles of a `MetricGrid`: every row of tiles reaches the right edge of the panel (SNW-5605: no hole at the end of a short row). */
export async function gridHoles(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const grid of Array.from(document.querySelectorAll<HTMLElement>('[role="group"]'))) {
      const tiles = Array.from(grid.children).filter((c) => /_metric_/.test(c.className));
      const box = grid.getBoundingClientRect();
      if (tiles.length === 0 || box.width === 0 || grid.closest("dialog") !== null) continue;
      const rows = new Map<number, number>();
      for (const tile of tiles) {
        const r = tile.getBoundingClientRect();
        const key = Math.round(r.top);
        rows.set(key, Math.max(rows.get(key) ?? 0, r.right));
      }
      for (const right of rows.values()) if (right < box.right - 2) out.push(`grid «${grid.getAttribute("aria-label") ?? ""}» has a hole ${String(Math.round(box.right - right))} px wide at the end of a row`);
    }
    return out;
  });
}

/** The controls of an open sheet reach the right margin of its body, like the header and the footer do (SNW-5605: no strip left on desktop). */
export async function sheetFieldGap(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const dialog of Array.from(document.querySelectorAll("dialog[open]"))) {
      const body = dialog.querySelector<HTMLElement>('[class*="_body_"]');
      if (body === null) continue;
      const inner = body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight);
      let right = 0;
      for (const control of Array.from(body.querySelectorAll("input, select, textarea"))) right = Math.max(right, control.getBoundingClientRect().right);
      if (right > 0 && right < inner - 2) out.push(`sheet fields stop ${String(Math.round(inner - right))} px before the right margin`);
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

/**
 * The spacing tokens (--space-*), in px, plus the 2 px sliver of the page between list rows and between a row's title and note (the one
 * deliberate hairline of the design system). The vertical gap between two stacked blocks is one of these (or nothing at all).
 */
export const SPACE_SCALE = [0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64];

/** A stretch of empty page taller than this (px) between two stacked blocks is a hole, not a rhythm. */
export const MAX_VOID = 64;

/*
  Vertical rhythm (UX audit «ritmo»): what a picture shows as «gap inutili» but a number can prove. Everything is read from the
  rendered boxes of the page's main column (and of an open sheet):
    - off-scale gap   the space between two stacked siblings is not a spacing token
    - void            the space between two stacked siblings is taller than MAX_VOID
    - empty box       an element with height and nothing in it (no text, no control, no picture, nothing painted)
    - orphan section  a section whose title has no content under it (the title and its action, then the next section)
    - detached title  a section title closer to the block above than to its own content
    - top void        the first block of the page starts too far under the top bar
*/
export async function rhythmProblems(page: Page): Promise<string[]> {
  return page.evaluate(({ scale, maxVoid }) => {
    const out = new Set<string>();
    const roots = Array.from(document.querySelectorAll<HTMLElement>("main, dialog[open]"));
    const label = (el: Element): string => {
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
      const cls = String(el.className).split(" ")[0]?.replace(/^_?/, "").replace(/_[a-z0-9]{5,}_\d+$/i, "") ?? "";
      return `${el.tagName.toLowerCase()}.${cls}${text === "" ? "" : ` «${text}»`}`;
    };
    const painted = (el: Element): boolean => {
      const s = getComputedStyle(el);
      const border = (side: "Top" | "Right" | "Bottom" | "Left"): boolean => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && s.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none";
      return (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent") || s.backgroundImage !== "none" || border("Top") || border("Right") || border("Bottom") || border("Left") || s.boxShadow !== "none";
    };
    const inFlow = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const s = getComputedStyle(el);
      if (s.display === "none" || s.display === "contents" || s.position === "absolute" || s.position === "fixed" || s.position === "sticky") return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true });
    };
    for (const root of roots) {
      for (const parent of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
        if (["TABLE", "TBODY", "THEAD", "TR", "SVG", "SELECT", "DETAILS"].includes(parent.tagName.toUpperCase()) || parent.closest("svg") !== null || parent.closest("details:not([open])") !== null) continue;
        const ps = getComputedStyle(parent);
        // A row of side-by-side items has no vertical gap to measure.
        if (ps.display.includes("flex") && ps.flexDirection.startsWith("row") && ps.flexWrap === "nowrap") continue;
        // The rows of a grid with columns are as tall as their tallest cell: the space under a short cell is the grid's, not a gap.
        if (ps.display.includes("grid") && ps.gridTemplateColumns.split(" ").length > 1) continue;
        const kids = Array.from(parent.children).filter(inFlow).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        for (let i = 1; i < kids.length; i += 1) {
          const a = kids[i - 1];
          const b = kids[i];
          if (a === undefined || b === undefined) continue;
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const overlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          // Side by side (a grid cell next to another), or overlapping: not a vertical neighbour.
          if (overlap < Math.min(ra.width, rb.width) * 0.5 || rb.top < ra.bottom - 0.5) continue;
          const gap = rb.top - ra.bottom;
          if (!scale.some((s) => Math.abs(s - gap) < 0.6)) out.add(`off-scale gap ${String(Math.round(gap * 10) / 10)} px between ${label(a)} and ${label(b)}`);
          if (gap > maxVoid) out.add(`void of ${String(Math.round(gap))} px between ${label(a)} and ${label(b)}`);
        }
      }
      // Empty boxes: height, but no text, control, picture or paint.
      for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
        if (!inFlow(el) || el.closest("svg") !== null) continue;
        if (["TD", "TH", "SVG", "IMG", "CANVAS", "VIDEO", "INPUT", "SELECT", "TEXTAREA", "BUTTON", "IFRAME", "PROGRESS", "METER", "HR", "BR", "A", "SPAN", "LABEL", "SUMMARY", "KBD", "TIME"].includes(el.tagName.toUpperCase())) continue;
        if (el.getAttribute("aria-hidden") === "true" || (el.textContent ?? "").trim() !== "") continue;
        if (el.querySelector("svg, img, canvas, video, input, select, textarea, button, a, iframe, progress, meter, [role=img]") !== null || el.getAttribute("role") === "img" || el.hasAttribute("aria-label") || el.hasAttribute("aria-busy")) continue;
        const r = el.getBoundingClientRect();
        if (r.height >= 8 && !painted(el)) out.add(`empty box ${String(Math.round(r.width))}x${String(Math.round(r.height))} px: ${label(el)}`);
      }
      // Sections: a title with nothing under it; a title nearer to what is above than to its own content.
      for (const section of Array.from(root.querySelectorAll<HTMLElement>("section"))) {
        if (!inFlow(section)) continue;
        const head = section.querySelector<HTMLElement>(":scope > div:has(> h2), :scope > h2");
        if (head === null) continue;
        const body = Array.from(section.children).filter((c) => c !== head && inFlow(c));
        const title = (head.textContent ?? "").trim().slice(0, 24);
        if (body.length === 0) {
          // A section that only offers an action (a link beside its title) is honest; one with nothing at all is not.
          if (head.querySelector("a, button") === null) out.add(`orphan section «${title}»: a title and nothing under it`);
          continue;
        }
        const first = body[0];
        const above = section.previousElementSibling;
        if (first === undefined || above === null || !inFlow(above)) continue;
        const after = first.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
        const before = head.getBoundingClientRect().top - above.getBoundingClientRect().bottom;
        if (after > before + 0.5 && before >= 0) out.add(`detached title «${title}»: ${String(Math.round(after))} px to its content, ${String(Math.round(before))} px to the block above`);
      }
    }
    // Double padding: inside a card the first line of text of every direct child starts at the card's own inset; a child that pads
    // itself again (a row, a disclosure, a text button) starts further in and the card reads as ragged.
    for (const card of Array.from(document.querySelectorAll<HTMLElement>('main [class*="_card_"]'))) {
      if (!inFlow(card)) continue;
      const box = card.getBoundingClientRect();
      const inset = box.left + parseFloat(getComputedStyle(card).paddingLeft);
      for (const child of Array.from(card.children).filter(inFlow)) {
        if (child.matches("table, ul, ol, details:not([class*='_flush_']) , figure, svg") || getComputedStyle(child).backgroundColor !== "rgba(0, 0, 0, 0)") continue;
        // A row of cells (a calendar month, a strip of days) places its text by columns, not by the card's inset.
        const cs = getComputedStyle(child);
        if (cs.textAlign === "center" || ((cs.display.includes("grid") || cs.display.includes("flex")) && child.children.length > 1 && cs.flexDirection !== "column" && !(cs.display.includes("grid") && cs.gridTemplateColumns.split(" ").length === 1))) continue;
        const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
        let left: number | null = null;
        for (let node = walker.nextNode(); node !== null && left === null; node = walker.nextNode()) {
          if ((node.textContent ?? "").trim() === "") continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rect = range.getBoundingClientRect();
          if (rect.width <= 0) continue;
          // Text on a pill or a box of its own is padded by that box: the box's edge is what lines up.
          let box: HTMLElement | null = node.parentElement;
          let edge = rect.left;
          for (; box !== null && box !== card; box = box.parentElement) {
            // A cell that is not the first of a row of columns sits where its column puts it.
            const row = box.parentElement === null ? null : getComputedStyle(box.parentElement);
            if (row !== null && (row.display.includes("grid") || row.display.includes("flex")) && row.flexDirection !== "column" && box.previousElementSibling !== null && (!row.display.includes("grid") || row.gridTemplateColumns.split(" ").length > 1)) edge = Number.NEGATIVE_INFINITY;
            if (getComputedStyle(box).backgroundColor !== "rgba(0, 0, 0, 0)") edge = box.getBoundingClientRect().left;
          }
          left = edge;
        }
        // A control that draws its own box (a field, a button with a fill) is judged by its box, text inside it is indented on purpose.
        const first = child.querySelector<HTMLElement>("input, select, textarea, button, a");
        const own = first !== null && getComputedStyle(first).backgroundColor !== "rgba(0, 0, 0, 0)" ? first.getBoundingClientRect().left : null;
        const start = own ?? left;
        if (start !== null && start > inset + 0.5) out.add(`double padding: «${(child.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 24)}» starts ${String(Math.round(start - inset))} px inside the card's own inset`);
      }
    }
    // Top void: the page does not begin far under the top bar.
    const main = document.querySelector("main");
    const bar = document.querySelector("header");
    const first = main === null ? undefined : Array.from(main.querySelectorAll<HTMLElement>("nav, [class*='_back_'], h1, section, [class*='_card_']")).find(inFlow);
    if (bar !== null && first !== undefined) {
      const drop = first.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
      if (drop > 48) out.add(`top void of ${String(Math.round(drop))} px under the top bar`);
    }
    return Array.from(out);
  }, { scale: SPACE_SCALE, maxVoid: MAX_VOID });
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
      (el) => el.checkVisibility() && el.closest("dialog") === null && el.closest('[class*="_splitMaster_"]') === null && el.parentElement?.closest('[class*="_card_"], [class*="_callout_"], [class*="_body_"]') == null,
    );
    // The list beside an open food or recipe (master and detail) is a column of its own, not one of the two columns of the page's blocks.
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
    // Sister cards are the ones stacked in the same column: on a two-column page the bottom of one column and the top of the
    // other are unrelated edges (their difference is just the two heights), so the gap is measured within each column.
    const gaps = new Set<number>();
    const columns = new Map<number, DOMRect[]>();
    for (const card of cards) columns.set(Math.round(card.left), [...(columns.get(Math.round(card.left)) ?? []), card]);
    for (const stack of columns.values()) {
      for (let i = 1; i < stack.length; i += 1) {
        const before = stack[i - 1];
        const after = stack[i];
        if (before === undefined || after === undefined) continue;
        const gap = Math.round(after.top - before.bottom);
        if (gap > 0 && gap < 60) gaps.add(gap);
      }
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

/**
 * A tonal block inside a tonal panel (a Callout or a method of the registry with its own background, inside a Card) reads as a card in a
 * card. A flat note (no background) is the quiet form; an option or a tile of a Facts grid has no block of its own.
 */
export async function nestedTonal(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main [class*="_callout_"], main [class*="_method_"]'))) {
      if (!el.checkVisibility() || el.closest("dialog") !== null) continue;
      const bg = getComputedStyle(el).backgroundColor;
      if (bg === "rgba(0, 0, 0, 0)" || bg === "transparent") continue;
      if (el.parentElement?.closest('[class*="_card_"]') == null) continue;
      out.push(`tonal block «${(el.textContent ?? "").trim().slice(0, 40)}» inside a card`);
    }
    return out;
  });
}

export interface LayoutOptions {
  /** The live workout draws its figures from its own clamp()ed sizes on purpose: the type scale is not asked of it. */
  readonly typeScale?: boolean;
  /** Screens that have been flattened ask for the nested-tonal measure; the others adopt it as they are redesigned. */
  readonly noNesting?: boolean;
  /** The live workout's controls are bigger than the 44 px token on purpose (64 px and up, asserted by `liveTrayProblems`): that height is not an odd button. */
  readonly largeControls?: boolean;
}

/** True for a sentence about a button taller than 64 px: a large control of the workout, not a stray height. */
function isLargeControl(sentence: string): boolean {
  const m = /^(?:button «.*»|control wraps: «.*») is (\d+) px tall$/.exec(sentence);
  return m !== null && Number(m[1]) >= 64;
}

/** Every measure of this module on the screen now shown, as one list of sentences (empty = clean): the one entry point of the design audits. */
export async function layoutProblems(page: Page, options: LayoutOptions = {}): Promise<string[]> {
  const all = [
    ...(await oddButtons(page)),
    ...(options.typeScale === false ? [] : (await offScaleText(page)).map((s) => `off-scale type ${s}`)),
    ...(await unevenRows(page)),
    ...(await gridHoles(page)),
    ...(await repeatedFigures(page)).map((s) => `repeated figure ${s}`),
    ...(await cutOrWrapped(page)),
    ...(await headerProblems(page)),
    ...edgeProblems(await leftEdges(page)),
    ...(await columnProblems(page)),
    ...(await titleAndGaps(page)),
    ...(await wrappedLabels(page)),
    ...(options.noNesting === true ? await nestedTonal(page) : []),
  ];
  return options.largeControls === true ? all.filter((sentence) => !isLargeControl(sentence)) : all;
}

/**
 * Rows of a list keep two levels: the row's figure (and its actions) sit beside the text or under it, never so squeezed that the
 * text takes more than two lines or the row is taller than `maxHeight` px (a name, a quantity and a cost broken over three
 * lines with a widow). `selector` picks the rows (e.g. the entries of a meal).
 */
export async function squeezedRows(page: Page, selector: string, maxHeight = 104): Promise<string[]> {
  return page.evaluate(
    ({ selector: sel, maxHeight: limit }) => {
      const out: string[] = [];
      for (const row of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
        const box = row.getBoundingClientRect();
        if (box.width === 0) continue;
        const name = (row.textContent ?? "").trim().slice(0, 30);
        if (box.height > limit) out.push(`row «${name}» is ${String(Math.round(box.height))} px tall (max ${String(limit)})`);
        // A leaf of text broken over more than two lines (a name, a quantity and a cost run together and left with a widow).
        for (const text of Array.from(row.querySelectorAll<HTMLElement>("span, a, p"))) {
          if (text.children.length > 0) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const lines = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top / 4))).size;
          if (lines > 2) out.push(`row «${name}» breaks «${(text.textContent ?? "").trim().slice(0, 24)}» over ${String(lines)} lines`);
        }
      }
      return out;
    },
    { selector, maxHeight },
  );
}

/**
 * The bar above a searchable list (the search field, the filters, the line with the count and the order) is the same on every
 * list screen: field height, the field's left edge and width, and the order's select aligned to the list's right edge.
 * Returns the numbers the screens must share.
 */
export interface ListBarShape {
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly sortRight: number | null;
  readonly listRight: number | null;
}

export async function listBarShape(page: Page): Promise<ListBarShape> {
  return page.evaluate(() => {
    const round = (n: number): number => Math.round(n * 2) / 2;
    const search = document.querySelector<HTMLElement>("main input[type='search']");
    // The order is the last select of the bar: Foods has the «Corsia» and role filters before it.
    const sort = Array.from(document.querySelectorAll<HTMLElement>("main select")).at(-1) ?? null;
    const list = document.querySelector<HTMLElement>("main ul");
    const box = search?.getBoundingClientRect();
    return {
      left: round(box?.left ?? -1),
      width: round(box?.width ?? -1),
      height: round(box?.height ?? -1),
      sortRight: sort === null ? null : round(sort.getBoundingClientRect().right),
      listRight: list === null ? null : round(list.getBoundingClientRect().right),
    };
  });
}

/**
 * A secondary gesture (a row with a chevron: «I ate something else», «Set the limits») is quiet: regular weight, the secondary
 * tone, not bold like a figure, and its words start at the edge of the panel or section it belongs to.
 */
export async function quietGesture(page: Page, name: string): Promise<{ readonly weight: number; readonly left: number; readonly sectionLeft: number; readonly height: number }> {
  return page.evaluate((text) => {
    const link = Array.from(document.querySelectorAll<HTMLElement>("main a")).find((a) => a.textContent?.trim() === text);
    const section = link?.closest("section");
    const head = section?.querySelector("h2");
    return {
      weight: Number(getComputedStyle(link ?? document.body).fontWeight),
      left: Math.round((link?.getBoundingClientRect().left ?? -1) * 2) / 2,
      sectionLeft: Math.round((head?.getBoundingClientRect().left ?? -2) * 2) / 2,
      height: Math.round(link?.getBoundingClientRect().height ?? 0),
    };
  }, name);
}

/** True when the text sits inside a panel (a `section`) of the main content: a sentence outside every card reads as loose. */
export async function insidePanel(page: Page, text: string): Promise<boolean> {
  return page.evaluate((needle) => {
    const found = Array.from(document.querySelectorAll<HTMLElement>("main p")).find((p) => (p.textContent ?? "").includes(needle));
    return found?.closest("section") != null;
  }, text);
}

/** The opacity of the background of a button or link by its name: 0 for a quiet (text) action, above 0 for a tonal or filled one, -1 when there is none. */
export async function fillOf(page: Page, name: string): Promise<number> {
  return page.evaluate((label) => {
    const control = Array.from(document.querySelectorAll<HTMLElement>("main button, main a")).find((el) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim() === label);
    if (control === undefined) return -1;
    const match = /rgba?\(([^)]+)\)/.exec(getComputedStyle(control).backgroundColor);
    const parts = (match?.[1] ?? "0,0,0,0").split(/[ ,/]+/).filter((p) => p !== "");
    return parts.length >= 4 ? Number(parts[3]) : 1;
  }, name);
}

/** Whether the sticky ancestor of the named button also holds the other named button (a floating tray that carries a removal too). */
export async function stickyHolds(page: Page, name: string, other: string): Promise<boolean> {
  return page.evaluate(
    ({ a, b }) => {
      const find = (label: string): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>("main button, main a")).find((el) => (el.textContent ?? "").trim() === label);
      let node: HTMLElement | null | undefined = find(a);
      const target = find(b);
      while (node != null && node !== document.body) {
        if (getComputedStyle(node).position === "sticky") return target !== undefined && node.contains(target);
        node = node.parentElement;
      }
      return false;
    },
    { a: name, b: other },
  );
}

/**
 * The workout in progress is used with a wet hand at arm's length: on a phone the navigation steps aside (nothing but the session),
 * the one big gesture is at least 64 px tall and wider than any other button of the tray, and the whole tray is inside the viewport
 * (reachable without scrolling). Returns the sentences of what fails (empty = fine).
 */
export async function liveTrayProblems(page: Page, primaryName: string): Promise<string[]> {
  return page.evaluate((name) => {
    const out: string[] = [];
    const vh = window.innerHeight;
    const phone = window.innerWidth < 600;
    const nav = document.querySelector<HTMLElement>("nav[aria-label]:not([aria-label=''])");
    const bar = Array.from(document.querySelectorAll<HTMLElement>("nav")).find((n) => getComputedStyle(n).position === "fixed");
    if (phone && bar !== undefined && getComputedStyle(bar).display !== "none") out.push("the bottom navigation is still on screen during the workout");
    void nav;
    const buttons = Array.from(document.querySelectorAll<HTMLElement>("main button"));
    const primary = buttons.find((b) => b.textContent?.trim() === name);
    if (primary === undefined) return [...out, `no «${name}» button`];
    const box = primary.getBoundingClientRect();
    if (box.height < 64) out.push(`«${name}» is ${Math.round(box.height)} px tall, under 64`);
    if (box.bottom > vh + 0.5) out.push(`«${name}» ends at ${Math.round(box.bottom)} px, below the viewport (${vh})`);
    const group = primary.closest<HTMLElement>("[role=group]");
    for (const other of Array.from(group?.querySelectorAll<HTMLElement>("button") ?? [])) {
      if (other !== primary && other.getBoundingClientRect().width > box.width) out.push(`«${other.textContent?.trim() ?? ""}» is wider than the primary «${name}»`);
    }
    return out;
  }, primaryName);
}

/*
  Wide screens (tablet 820, desktop 1440): what a phone stretched over a big screen looks like, measured. SNW-4901.
*/

/** The most characters a paragraph may carry on one line: past it the eye loses the start of the next line. */
export const MAX_LINE_CHARS = 100;
/** The widest hole a row may leave between its text and its figure/action (px): past it the eye cannot pair name and value. */
export const MAX_ROW_GAP = 420;
/** The most one column may be taller than its neighbour in the same row before the page shows a hole (px). */
export const MAX_COLUMN_HOLE = 260;

/** Paragraphs that run more than MAX_LINE_CHARS characters on a line, named with the number. */
export async function longLines(page: Page): Promise<string[]> {
  return page.evaluate((max) => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main p"))) {
      const text = (el.textContent ?? "").trim();
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
      const lines = Math.max(1, Math.round(r.height / lineHeight));
      // A single line is as long as the text: only one that fills its box (or wraps) is a long measure.
      const perLine = lines === 1 ? Math.min(text.length, (r.width / (parseFloat(style.fontSize) * 0.5))) : text.length / lines;
      if (text.length > 60 && perLine > max) out.push(`${el.tagName.toLowerCase()} "${text.slice(0, 30)}…" ≈${Math.round(perLine)} characters per line`);
    }
    return out;
  }, MAX_LINE_CHARS);
}

/** List rows whose text and figure/action are further apart than MAX_ROW_GAP px (a row stretched over a desktop). */
export async function stretchedRows(page: Page): Promise<string[]> {
  return page.evaluate((max) => {
    const out: string[] = [];
    for (const li of Array.from(document.querySelectorAll<HTMLElement>("main ul > li"))) {
      const text = li.querySelector<HTMLElement>("[class*='text']");
      const end = li.querySelector<HTMLElement>("[class*='end']");
      if (text === null || end === null) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const textRight = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
      const gap = end.getBoundingClientRect().left - textRight;
      if (gap > max) out.push(`row "${(text.textContent ?? "").trim().slice(0, 30)}": ${Math.round(gap)} px between text and figure`);
    }
    return out;
  }, MAX_ROW_GAP);
}

/** Side-by-side columns (a grid with children on the same top) whose heights differ by more than MAX_COLUMN_HOLE px. */
export async function columnHoles(page: Page): Promise<string[]> {
  return page.evaluate((max) => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      const style = getComputedStyle(el);
      if (style.display !== "grid" || style.gridTemplateColumns.split(" ").length < 2) continue;
      // A Split is a panel beside its list: the panel is meant to be shorter (and sticky), not a hole.
      if (el.className.toString().includes("split")) continue;
      const kids = Array.from(el.children).filter((c) => c.getBoundingClientRect().height > 0);
      const first = kids[0]?.getBoundingClientRect();
      if (first === undefined) continue;
      const row = kids.filter((c) => Math.abs(c.getBoundingClientRect().top - first.top) < 2);
      if (row.length < 2) continue;
      const heights = row.map((c) => c.getBoundingClientRect().height);
      const diff = Math.max(...heights) - Math.min(...heights);
      if (diff > max) out.push(`${el.className.toString().split(" ")[0] ?? el.tagName}: columns differ by ${Math.round(diff)} px`);
    }
    return out;
  }, MAX_COLUMN_HOLE);
}

/** Space left unused at the end of the viewport-high page: the content ends far above the bottom of a tall screen (px of void). */
export async function emptyTail(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const last = main?.lastElementChild?.getBoundingClientRect();
    return last === undefined ? 0 : Math.max(0, window.innerHeight - last.bottom);
  });
}

/** Newspaper columns (CSS `columns`): the bottom of the last block of each column; they must end within MAX_COLUMN_HOLE px of each other, or the short side is a hole (SNW-6900). */
export async function columnBottoms(page: Page): Promise<string[]> {
  return page.evaluate((max) => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      if (getComputedStyle(el).columnCount === "auto") continue;
      const kids = Array.from(el.children).filter((c) => c.getBoundingClientRect().height > 0);
      const bottoms = new Map<number, number>();
      for (const c of kids) {
        const r = c.getBoundingClientRect();
        const key = Math.round(r.left);
        bottoms.set(key, Math.max(bottoms.get(key) ?? 0, r.bottom));
      }
      if (bottoms.size < 2) continue;
      const values = [...bottoms.values()];
      const diff = Math.max(...values) - Math.min(...values);
      if (diff > max) out.push(`${el.className.toString().split(" ")[0] ?? el.tagName}: columns end ${Math.round(diff)} px apart`);
    }
    return out;
  }, MAX_COLUMN_HOLE);
}
