import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ids, kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";

/*
  The guardian of consistency of the whole app. It walks EVERY route known to apps/web/src/routes.tsx (and the route tables of the
  features), on each of the three widths, and measures what a person sees as «things that are not aligned»:

    - the left and right edge of the content, and where the title starts (the same gutter on every route, from the tokens);
    - the top bar (height, place of the brand and of the search button) and the gap between the bars and the page title;
    - the size, weight and line of the page title, and every font size drawn (only the sizes of the type scale);
    - the widest the content ever gets on a desktop (no phone stretched over 1440 px);
    - sideways scroll, targets under 44 px and colour contrast (axe) in each of the three palettes.

  A route that disagrees with the others fails the test and is named with the numbers. When a new route is added to routes.tsx the
  test asks for a sample URL for it (SAMPLES below), so no screen can escape the check.

    E2E_PORT=5450 pnpm --filter @sinew/e2e test consistency --trace off
*/

const here = dirname(fileURLToPath(import.meta.url));
const WEB = join(here, "../../../apps/web/src");

/** Sample URLs for the routes that are not plain pages (parameters, or one entry that serves a whole group of screens). */
const SAMPLES: Readonly<Record<string, readonly string[]>> = {
  "/pantry/:foodId": [`/pantry/${ids.pasta}`],
  "/progress/:screen": ["/progress/photos", "/progress/journal", "/progress/wellbeing", "/progress/soreness", "/progress/insights", "/progress/no-such-screen"],
  "/intervals/activities/:id": ["/intervals/activities/not-a-session"],
  "/gear/*": ["/gear", "/gear/new", "/gear/assign"],
  "/weather/*": ["/weather", "/weather/place"],
  "/import/*": ["/import"],
  "/meals/*": ["/meals/spending", "/meals/prices", "/meals/micros", `/meals/micros/${ids.eggs}`, "/meals/fueling", "/meals/supplements", "/meals/reminders", "/meals/optimize"],
  "/settings/*": ["/settings/import/quarantine", "/settings/gestures", "/settings/restore", "/settings/history", "/settings/history/sandbox/00000000-0000-4000-8000-000000000001"],
  "/foods/*": ["/foods", "/foods/new", `/foods/${ids.eggs}`, "/foods/off", "/foods/photo"],
  "/recipes/*": ["/recipes", "/recipes/new", "/recipes/import"],
  "/training/*": ["/training", "/training/new", "/training/log", "/training/records"],
  "*": ["/no-such-page"],
};

/** The paths declared in routes.tsx and in the route tables of the features, as written there. */
function declaredPaths(): string[] {
  const files = [join(WEB, "routes.tsx")];
  const features = join(WEB, "features");
  for (const dir of readdirSync(features)) {
    for (const name of ["routes.ts", "routes.tsx"]) {
      try {
        readFileSync(join(features, dir, name));
        files.push(join(features, dir, name));
      } catch {
        // This feature has no route table of its own.
      }
    }
  }
  const found = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(/path:\s*"([^"]+)"/g)) found.add(match[1] ?? "");
    // The foods table spells its two groups as an array of strings.
    for (const match of readFileSync(file, "utf8").matchAll(/\["(\/[^\]]*)\]\.map/g)) for (const p of (match[1] ?? "").split(/",\s*"/)) found.add(p.replace(/"/g, ""));
  }
  return [...found].filter((p) => p !== "");
}

function urls(): string[] {
  const out: string[] = [];
  for (const path of declaredPaths()) {
    const samples = SAMPLES[path];
    if (samples !== undefined) out.push(...samples);
    else if (path.includes(":") || path.includes("*")) throw new Error(`consistency.spec.ts: route «${path}» needs sample URLs in SAMPLES`);
    else out.push(path);
  }
  return [...new Set(out)];
}

interface Measure {
  readonly url: string;
  readonly measure: string;
  readonly topbar: { readonly height: number; readonly top: number; readonly search: number; readonly brand: number };
  readonly content: { readonly left: number; readonly right: number; readonly width: number };
  readonly title: { readonly left: number; readonly size: number; readonly weight: string; readonly line: number; readonly gap: number } | null;
  readonly children: { readonly left: number; readonly right: number };
  readonly sizes: readonly string[];
}

async function measure(page: Page, url: string): Promise<Measure> {
  return page.evaluate((u) => {
    const rect = (el: Element) => el.getBoundingClientRect();
    const top = document.querySelector("header");
    const search = document.querySelector('a[href="/go"]');
    const brand = top?.querySelector("a[href='/']") ?? null;
    const main = document.getElementById("main");
    const content = main?.firstElementChild ?? document.body;
    const tabs = content.querySelector(":scope > nav");
    const h1 = content.querySelector("h1");
    const header = h1?.closest("header") ?? h1;
    const chromeBottom = Math.max(top === null ? 0 : rect(top).bottom, tabs === null ? 0 : rect(tabs).bottom);
    const c = rect(content);
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const child of Array.from(content.children)) {
      if (child === tabs) continue;
      const r = rect(child);
      if (r.width === 0 || r.height === 0) continue;
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
    }
    // Every font size drawn on the page (text nodes only), to be compared with the type scale.
    const sizes = new Set<string>();
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (parent === null || (node.textContent ?? "").trim() === "") continue;
      const r = rect(parent);
      if (r.width === 0 || r.height === 0) continue;
      sizes.add(getComputedStyle(parent).fontSize);
    }
    const title = h1 === null || header === null ? null : { left: rect(h1).left, size: parseFloat(getComputedStyle(h1).fontSize), weight: getComputedStyle(h1).fontWeight, line: rect(h1).height, gap: rect(header).top - chromeBottom };
    return {
      url: u,
      measure: content instanceof HTMLElement ? (content.dataset["measure"] ?? "") : "",
      topbar: { height: top === null ? 0 : rect(top).height, top: top === null ? 0 : rect(top).top, search: search === null ? 0 : window.innerWidth - rect(search).right, brand: brand === null ? 0 : rect(brand).left },
      content: { left: c.left, right: c.right, width: c.width },
      title,
      children: { left, right },
      sizes: [...sizes],
    };
  }, url);
}

/** The font sizes of the type scale, in px, read from the tokens as the browser resolves them. */
async function typeScale(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    const sizes = new Set<number>();
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        const list = "cssRules" in rule ? Array.from((rule as CSSGroupingRule).cssRules) : [rule];
        for (const inner of list) {
          if (!(inner instanceof CSSStyleRule)) continue;
          for (const name of Array.from(inner.style)) {
            if (!name.startsWith("--font-size-")) continue;
            probe.style.fontSize = `var(${name})`;
            sizes.add(parseFloat(getComputedStyle(probe).fontSize));
          }
        }
      }
    }
    probe.remove();
    return [...sizes];
  });
}

function mode<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const round = (n: number): number => Math.round(n * 2) / 2;

/** Opens a route and waits for the shell. A machine under load can drop a navigation now and then: one reload is allowed, a route that still draws no shell fails. */
async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  // The shell paints before the screen's code arrives (its main area is then marked busy): wait for the screen itself.
  const shell = page.locator("#main:not([aria-busy])");
  if (!(await shell.waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false))) await page.reload();
  await expect(shell, `${url} draws no shell`).toBeVisible({ timeout: 20_000 });
}

const PALETTES = ["forest", "minimal", "vivid"] as const;

test("every route shares the same gutter, title, bars and type scale on every width", async ({ page }, info) => {
  test.setTimeout(420_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  const all = urls();
  expect(all.length).toBeGreaterThan(30);
  const scale = new Set((await typeScale(page)).map(round));
  const results: Measure[] = [];
  const problems: string[] = [];
  const project = info.project.name;

  for (const url of all) {
    await visit(page, url);
    await page.waitForTimeout(200);
    const m = await measure(page, url);
    results.push(m);
    if (!(await noSidewaysScroll(page))) problems.push(`${project} ${url}: scrolls sideways`);
    for (const s of await smallTargets(page, { allowInlineLinks: true })) problems.push(`${project} ${url}: small target ${s}`);
    for (const size of m.sizes) if (!scale.has(round(parseFloat(size)))) problems.push(`${project} ${url}: font size ${size} is not in the type scale`);
    if (m.children.left < m.content.left - 0.5) problems.push(`${project} ${url}: content starts ${String(round(m.content.left - m.children.left))} px left of the gutter`);
    if (m.children.right > m.content.right + 0.5) problems.push(`${project} ${url}: content sticks out ${String(round(m.children.right - m.content.right))} px on the right`);
  }

  // The same value on every route: the most common one is the reference, the others are named.
  const same = <T>(label: string, pick: (m: Measure) => T | null, group: (m: Measure) => string = () => ""): void => {
    const reference = (g: string) => mode(results.filter((m) => group(m) === g).flatMap((m) => (pick(m) === null ? [] : [JSON.stringify(pick(m))])));
    for (const m of results) {
      const value = pick(m);
      if (value !== null && JSON.stringify(value) !== reference(group(m))) problems.push(`${project} ${m.url}: ${label} ${JSON.stringify(value)} instead of ${String(reference(group(m)))}`);
    }
  };
  same("top bar height", (m) => round(m.topbar.height));
  same("top bar top", (m) => round(m.topbar.top));
  same("search button from the right", (m) => round(m.topbar.search));
  same("brand from the left", (m) => (project === "phone" ? round(m.topbar.brand) : null));
  same("content left edge", (m) => round(m.content.left));
  same("content right edge", (m) => round(m.content.right), (m) => m.measure);
  same("title left edge", (m) => (m.title === null ? null : round(m.title.left)));
  same("title size", (m) => (m.title === null ? null : round(m.title.size)));
  same("title weight", (m) => m.title?.weight ?? null);
  same("title gap under the bars", (m) => (m.title === null ? null : round(m.title.gap)));
  // The title starts where the content starts (no screen indents its own title).
  for (const m of results) if (m.title !== null && Math.abs(m.title.left - m.content.left) > 0.5) problems.push(`${project} ${m.url}: the title starts ${String(round(m.title.left - m.content.left))} px from the content edge`);
  // No screen goes without a title.
  for (const m of results) if (m.title === null) problems.push(`${project} ${m.url}: no page title (h1)`);
  // A desktop is not a stretched phone: the content never gets wider than the wide layout token.
  if (project === "desktop") {
    const wide = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.inlineSize = "var(--layout-wide)";
      document.body.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    });
    for (const m of results) if (m.content.width > wide + 0.5) problems.push(`${project} ${m.url}: content is ${String(round(m.content.width))} px wide, over the layout token (${String(wide)})`);
  }
  expect(problems).toEqual([]);
});

for (const palette of PALETTES) {
  test(`every route passes axe (contrast included) in the ${palette} palette`, async ({ page }, info) => {
    test.setTimeout(420_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    const problems: string[] = [];
    for (const url of urls()) {
      await visit(page, url);
      await page.waitForTimeout(150);
      for (const v of await axeViolations(page)) problems.push(`${info.project.name} ${palette} ${url}: ${v}`);
    }
    expect(problems).toEqual([]);
  });
}
