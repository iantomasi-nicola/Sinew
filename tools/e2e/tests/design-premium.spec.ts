import { expect, test } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";
import { trainingBackup } from "./support/training-backup";

/*
  The visual language (docs/DESIGN_DIRECTION.md) measured in the browser, where the cascade, the font file and the glass are real:
  the width axis is loaded and used, figures keep tabular digits, a control gives way under the finger (and does not with reduced
  motion), and on a phone no text is read in the strip under the navigation capsule.
*/

test("titles and key figures are set wide with the self-hosted font, and digits are tabular", async ({ page }) => {
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.goto("/shopping");
  const figure = page.locator("dl dd span span", { hasText: "€" }).first();
  await expect(figure).toBeVisible();
  // `fonts.ready` only waits for what the page already asked for: ask for the probe's face and stretch before measuring.
  await page.evaluate(async () => {
    await document.fonts.load('44px "Roboto Flex"', "2480");
    await document.fonts.load('stretch 151% 44px "Roboto Flex"', "2480").catch(() => undefined);
    await document.fonts.ready;
  });
  const found = await figure.evaluate((el) => {
    const width = (stretch: string): number => {
      const probe = document.createElement("span");
      probe.textContent = "24802480";
      // Large on purpose: where glyph advances are rounded to whole pixels (CI's Linux Chrome: 100 px against 108 px at 44 px, a ratio of exactly 1.08), a small probe measures the rounding, not the axis.
      probe.style.cssText = `position:absolute;font-family:"Roboto Flex";font-size:400px;font-stretch:${stretch}`;
      document.body.append(probe);
      const w = probe.getBoundingClientRect().width;
      probe.remove();
      return w;
    };
    const s = getComputedStyle(el);
    const title = getComputedStyle(document.querySelector("h1") ?? el);
    return { stretch: parseFloat(s.fontStretch), digits: s.fontVariantNumeric, title: parseFloat(title.fontStretch), text: parseFloat(getComputedStyle(document.body).fontStretch), ratio: width("151%") / width("100%") };
  });
  expect(found.stretch).toBeGreaterThan(found.title);
  expect(found.title).toBeGreaterThan(found.text);
  expect(found.digits).toContain("tabular-nums");
  // The width axis is really in the file that was loaded: a font without it would draw both probes alike.
  expect(found.ratio).toBeGreaterThan(1.08);
});

for (const reduced of [false, true]) {
  test(`a pressed button ${reduced ? "stays still with reduced motion" : "gives way by 2%"}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await page.goto("/shopping");
    const button = page.getByRole("link", { name: "Aggiungi alla lista" }).first();
    await expect(button).toBeVisible();
    await button.hover();
    await page.mouse.down();
    await expect.poll(() => button.evaluate((el) => getComputedStyle(el).scale)).toBe(reduced ? "1" : "0.98");
    // The pointer leaves before the release, so nothing is activated.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  });
}

test("two or three choices stay on one line, and a title alone sits on the axis of its actions", async ({ page }) => {
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.goto("/meals?view=day");
  const day = await page.getByRole("radio", { name: "Giorno", exact: true }).boundingBox();
  const week = await page.getByRole("radio", { name: "Settimana", exact: true }).boundingBox();
  expect(day?.y).toBe(week?.y);
  await page.goto("/shopping");
  const days = await Promise.all(["3 giorni", "7 giorni", "14 giorni"].map((name) => page.getByRole("radio", { name, exact: true }).boundingBox()));
  expect(new Set(days.map((box) => box?.y)).size).toBe(1);
  await page.goto("/foods");
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  const action = await page.getByRole("link", { name: "Aggiungi alimento" }).boundingBox();
  const middle = (box: { y: number; height: number } | null): number => (box === null ? Number.NaN : box.y + box.height / 2);
  expect(Math.abs(middle(title) - middle(action))).toBeLessThanOrEqual(1);
});

test("a date fits its field in half a row, and a workout of the week stands out of its day", async ({ page }) => {
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await page.goto("/training/records?sheet=add");
  const date = page.getByRole("dialog").getByLabel("Giorno", { exact: true });
  await expect(date).toHaveValue(/20\d\d$/);
  expect(await date.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.goto("/training");
  const tile = page.locator("[data-swipe-face]").first();
  await expect(tile).toBeVisible();
  const [own, day] = await tile.evaluate((el) => {
    const panel = el.parentElement?.closest("section, article, [class*=weekDay]");
    return [getComputedStyle(el).backgroundColor, panel === null || panel === undefined ? "none" : getComputedStyle(panel).backgroundColor];
  });
  expect(day).not.toBe("none");
  expect(own).not.toBe(day);
});

test("phone: the strip under the navigation capsule is the colour of the page, whatever scrolls there", async ({ page, context }, info) => {
  test.skip(info.project.name !== "phone", "the capsule exists on the phone only");
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.goto("/meals?view=day");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The pixels are read in a blank page: the app's own security policy does not let it open a picture from a data address.
  const reader = await context.newPage();
  await page.bringToFront();
  for (const y of [0, 180, 360]) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(200);
    const strip = await page.screenshot({ clip: { x: 40, y: 838, width: 310, height: 5 } });
    const spread = await reader.evaluate(async (png) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()).catch(() => null);
      if (image === null) return -1;
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      if (context === null) return -1;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      let low = 255;
      let high = 0;
      for (let i = 1; i < data.length; i += 4) {
        low = Math.min(low, data[i] ?? 0);
        high = Math.max(high, data[i] ?? 0);
      }
      return high - low;
    }, strip.toString("base64"));
    expect(spread, `scrolled by ${String(y)} px`).toBeGreaterThanOrEqual(0);
    expect(spread, `scrolled by ${String(y)} px`).toBeLessThan(14);
  }
});
