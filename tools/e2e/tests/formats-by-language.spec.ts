import { expect, test, type Page } from "./support/test";
import { nowMs } from "./support/clock";
import { importBackup, watchErrors } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Dates, numbers, money and units follow the chosen language on the main screens (SNW-2803), on the synthetic week of
  support/today-backup.ts. Worked out by hand (see today.spec.ts): mean weight 80,5 kg, shopping total 4,50 euro,
  1,20 + 1,50 + 1,80, plan 480 kcal, eggs 2 pieces costing 0,60 euro. The weekday and month come from Intl in the same
  language, so the test does not depend on the day it runs.
*/
const LANGUAGES = [
  { locale: "it", weight: "80,5 kg", total: "4,50 €", egg: "0,60 €", pieces: "2 pezzi", pack: "1 confezione", sample: "1,80 €", words: ["Oggi", "Alimentazione"], decimal: ",", wrongDecimal: /80\.5/ },
  { locale: "en", weight: "80.5 kg", total: "€4.50", egg: "€0.60", pieces: "2 pieces", pack: "1 pack", sample: "€1.80", words: ["Today", "Nutrition"], decimal: ".", wrongDecimal: /80,5/ },
] as const;

async function language(page: Page, locale: string): Promise<void> {
  await page.evaluate((x) => localStorage.setItem("sinew.locale", x), locale);
}

for (const lang of LANGUAGES) {
  test(`formats follow the language: ${lang.locale}`, async ({ page }) => {
    const errors = watchErrors(page);
    await importBackup(page, todayBackup());
    await language(page, lang.locale);

    await page.goto("/");
    const main = page.locator("main");
    for (const word of lang.words) await expect(main).toContainText(word);
    // The date line is the browser's own formatting in that language: weekday, month name and day, today.
    const expected = await page.evaluate(([l, ms]) => new Intl.DateTimeFormat(l === "en" ? "en-GB" : l, { weekday: "long", month: "long", day: "numeric" }).format(new Date(ms)), [lang.locale, nowMs()] as const);
    await expect(main.getByText(expected, { exact: true })).toBeVisible();
    // Number with the decimal mark of the language, with its unit; and never the other mark.
    await expect(main).toContainText(lang.weight);
    await expect(main).toContainText(lang.total);
    expect(await main.innerText()).not.toMatch(lang.wrongDecimal);
    // The short date of the last weigh-in, like «gio 24 dic» / «Thu 24 Dec».
    const yesterday = await page.evaluate(([l, ms]) => {
      const d = new Date(ms);
      d.setDate(d.getDate() - 1);
      return new Intl.DateTimeFormat(l === "en" ? "en-GB" : l, { weekday: "short", day: "numeric", month: "short" }).format(d).replace(/[.,]/g, "");
    }, [lang.locale, nowMs()] as const);
    expect((await main.innerText()).replace(/[.,]/g, "")).toContain(yesterday);

    await page.goto("/shopping");
    await expect(page.locator("main")).toContainText(lang.total);
    await expect(page.locator("main")).toContainText(lang.sample);
    await expect(page.locator("main")).toContainText(lang.pack);

    await page.goto("/meals");
    await expect(page.locator("main")).toContainText(lang.egg);
    await expect(page.locator("main")).toContainText(lang.pieces);
    expect(errors).toEqual([]);
  });
}
