import { dayAt } from "./support/clock";
import { record } from "./support/kitchen-backup";
import { importBackup, watchErrors } from "./support/page-checks";
import { expect, test, type Page } from "./support/test";
import { todayBackup } from "./support/today-backup";

/*
  SNW-7600..7604, from a photo of the phone: a goal said «100 %, reached» while it was not, text was read behind the floating navigation, the
  figure touched its ring, «Delete» was off the grid. The kitchen week plus a body-fat goal, all invented:

    21,7 % 65 days ago -> 14,8 % once, 62 days ago -> 20,5 % yesterday; goal 15 %, deadline 6 days ago: 5,5 points to go
*/
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const fat = (n: number, offset: number, bodyFatPercent: number) => record("weigh_ins", uuid(n), { id: uuid(n), day: dayAt(offset), weightKg: 80, bodyFatPercent, source: "manual" });
const GOAL = record("goals", uuid(410), { id: uuid(410), kind: "body-fat", direction: "decrease", target: 15, unit: "%", startValue: 21.7, startDay: dayAt(-65), deadline: dayAt(-6) });
const MET = record("goals", uuid(411), { id: uuid(411), kind: "weight", direction: "decrease", target: 81, unit: "kg", startValue: 85, startDay: dayAt(-66) });
const backup = (): Buffer => todayBackup({ extra: [fat(401, -65, 21.7), fat(402, -62, 14.8), fat(403, -1, 20.5), GOAL, MET] });

const SCREENS = ["/", "/meals", "/foods", "/recipes", "/pantry", "/shopping", "/checkin", "/progress", "/progress/insights", "/progress/insights?area=body&days=28", "/energy", "/report", "/training", "/training/log", "/training/records", "/calendar", "/more", "/settings"] as const;

const goalsCard = (page: Page) => page.getByRole("heading", { name: "Obiettivi", exact: true }).locator("xpath=ancestor::section[1]");

async function toTheEnd(page: Page): Promise<void> {
  // Lazy parts of a screen make it longer once they are reached: scroll until the end stays the end.
  await expect
    .poll(async () => {
      const before = await page.evaluate(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
        return document.documentElement.scrollHeight;
      });
      await page.waitForTimeout(250);
      return page.evaluate((h) => document.documentElement.scrollHeight === h && Math.abs(window.scrollY + window.innerHeight - h) <= 1, before);
    })
    .toBe(true);
}

for (const path of SCREENS) {
  test(`the end of ${path} is read above the navigation, with room`, async ({ page }, info) => {
    await importBackup(page, backup());
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await toTheEnd(page);
    const gap = await page.evaluate((phone) => {
      const nav = document.querySelector<HTMLElement>("#nav-destinations")?.closest("nav");
      const main = document.querySelector("main");
      if (nav === null || nav === undefined || main === null) return null;
      // On a phone the bar is at the bottom; the rail of a tablet is beside the page, which then ends at the edge of the screen.
      const limit = phone ? nav.getBoundingClientRect().top : window.innerHeight;
      let end = 0;
      let what = "";
      const see = (rect: DOMRect, text: string): void => {
        if (rect.width > 1 && rect.height > 1 && rect.bottom > end) [end, what] = [rect.bottom, text];
      };
      const shown = (el: Element): boolean => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const range = document.createRange();
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if ((node.textContent ?? "").trim() === "" || node.parentElement === null || !shown(node.parentElement)) continue;
        range.selectNodeContents(node);
        for (const rect of Array.from(range.getClientRects())) see(rect, (node.textContent ?? "").trim().slice(0, 40));
      }
      for (const el of Array.from(main.querySelectorAll("a[href], button, input, select, textarea, summary"))) if (shown(el)) see(el.getBoundingClientRect(), el.textContent?.trim().slice(0, 40) ?? el.tagName);
      return { room: limit - end, what };
    }, info.project.name === "phone");
    expect(gap).not.toBeNull();
    expect(gap?.room, `last thing on ${path}: «${gap?.what ?? ""}»`).toBeGreaterThanOrEqual(8);
  });
}

test("nothing is read through the navigation or beside it while the page scrolls", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the bar floats over the page on a phone only");
  await importBackup(page, backup());
  await page.goto("/progress");
  await expect(goalsCard(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  const box = await nav.boundingBox();
  if (box === null) throw new Error("the navigation is not drawn");
  const strip = async (y: number): Promise<string> => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
    await page.waitForTimeout(150);
    return (await page.screenshot({ clip: { x: 0, y: box.y, width: info.project.use.viewport?.width ?? 390, height: (info.project.use.viewport?.height ?? 844) - box.y } })).toString("base64");
  };
  // The strip from the top of the bar down is the same picture wherever the page is.
  const first = await strip(120);
  for (const y of [173, 260, 391, 644, 877]) expect((await strip(y)) === first, `something shows behind the navigation at scroll ${String(y)}`).toBe(true);
});

test("the page dissolves under the top bar once scrolled, and only then", async ({ page }) => {
  await importBackup(page, backup());
  await page.goto("/progress");
  await expect(goalsCard(page)).toBeVisible();
  const fade = () => page.locator("header").first().evaluate((el) => Number(getComputedStyle(el, "::after").opacity));
  expect(await fade()).toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
  await expect.poll(fade).toBe(1);
});

test("a goal missed after its deadline says so, its figure fits the ring and «Elimina» is on the grid", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto("/progress");
  const card = goalsCard(page);
  await expect(card.getByText(/^Scaduto il .+ · mancano 5,5 punti$/)).toBeVisible();
  await expect(card.getByText("17 %", { exact: true })).toBeVisible();
  await expect(card.getByText(/^Raggiunto il /)).toHaveCount(1);
  await expect(card.getByText("100 %", { exact: true })).toBeVisible();

  // The corners of the figure stay inside the hole of the ring (radius 37 of 100) with a margin of 2 px.
  const rings = await card.locator("figure").evaluateAll((figures) =>
    figures.map((figure) => {
      const ring = figure.querySelector("svg")?.getBoundingClientRect();
      const text = figure.querySelector('[class*="_value_"]')?.firstChild;
      if (ring === undefined || text === null || text === undefined) return -1;
      const range = document.createRange();
      range.selectNodeContents(text);
      const t = range.getBoundingClientRect();
      const [cx, cy] = [ring.x + ring.width / 2, ring.y + ring.height / 2];
      const far = Math.max(...[t.left, t.right].flatMap((x) => [t.top, t.bottom].map((y) => Math.hypot(x - cx, y - cy))));
      return ring.width * 0.37 - far;
    }),
  );
  expect(rings).toHaveLength(2);
  for (const margin of rings) expect(margin).toBeGreaterThanOrEqual(2);

  const remove = card.getByRole("button", { name: "Elimina obiettivo: Grasso corporeo" });
  const lefts = await remove.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const goal = button.closest('[class*="_goal_"]');
    return { label: range.getBoundingClientRect().left, grid: goal?.querySelector("dt")?.getBoundingClientRect().left ?? -1, height: button.getBoundingClientRect().height };
  });
  expect(Math.abs(lefts.label - lefts.grid)).toBeLessThanOrEqual(1);
  expect(lefts.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect(page.getByText("Obiettivo eliminato.")).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(remove).toBeVisible();
  expect(errors).toEqual([]);
});
