import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { layoutProblems } from "./support/layout-checks";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  SNW-6902 — each key is its own screen under Settings (/settings/ai, /settings/usda): opens from the address, survives a reload,
  Back returns to Settings, and search finds it. The key below is invented.
*/
const KEY = "synthetic-usda-key-0123456789abcdef";

async function look(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400);
  const where = `${test.info().project.name} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await axeViolations(page), `${where} axe`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  await shot(page, name);
}

test("the key screens open from the address, survive a reload, go Back to Settings and are found by search", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/settings/usda");
  await expect(page.getByRole("heading", { level: 1, name: "Chiave USDA FoodData Central" })).toBeVisible();
  await page.getByRole("textbox", { name: "Chiave USDA" }).fill(KEY);
  await page.getByRole("button", { name: "Memorizza la chiave USDA" }).click();
  await expect(page.getByText("Chiave salvata su questo dispositivo.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Chiave USDA FoodData Central" })).toBeVisible();
  await expect(page.getByText("synt••••cdef")).toBeVisible();
  // «Elimina» is one word on one line (it once broke into «Elimi / na»).
  const del = await page.getByRole("button", { name: "Elimina", exact: true }).boundingBox();
  expect(del?.height ?? 999, "Elimina on one line").toBeLessThanOrEqual(56);
  // Its word stands on the text edge of the panel (the same x as «Chiave salvata»).
  const edge = await page.evaluate(() => {
    const left = (text: string): number => {
      const el = Array.from(document.querySelectorAll("main *")).find((n) => n.children.length === 0 && n.textContent === text);
      if (el === undefined) return -1;
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().left;
    };
    return { word: left("Elimina"), text: left("Chiave salvata") };
  });
  expect(Math.abs(edge.word - edge.text), `edge ${JSON.stringify(edge)}`).toBeLessThanOrEqual(1);
  await look(page, "keys-usda");

  await page.goto("/settings/ai");
  await expect(page.getByRole("heading", { level: 1, name: "Chiavi AI" })).toBeVisible();
  // The words of the link (its box minus the 12 px padding of a text button) start where the text below starts.
  const linkBox = await page.getByRole("link", { name: "Ottieni una chiave Gemini", exact: true }).boundingBox();
  const noteBox = await page.getByText("Nessuna chiave salvata.").first().boundingBox();
  expect(Math.abs((linkBox?.x ?? 0) + 12 - (noteBox?.x ?? 99)), "key link on the text edge").toBeLessThanOrEqual(1);
  await look(page, "keys-ai");

  await page.goto("/settings");
  await page.getByText("Chiavi dei servizi", { exact: true }).click();
  await page.getByRole("link", { name: "Chiave Gemini" }).click();
  await expect(page).toHaveURL(/\/settings\/ai$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);

  await page.goto("/go");
  await page.getByRole("combobox").or(page.getByRole("textbox")).first().fill("chiave");
  await expect(page.getByText("Chiave USDA", { exact: true })).toBeVisible();
  await expect(page.getByText("Chiave AI (Gemini)", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
