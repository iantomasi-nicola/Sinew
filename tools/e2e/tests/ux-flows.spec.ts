import type { Json } from "@sinew/data";
import { expect, test, type Locator, type Page } from "./support/test";
import { FAKE_CAMERA_ARGS } from "./support/fake-camera";
import { installFakeOff } from "./support/fake-capture";
import { ids, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, watchErrors } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  The eight daily flows of docs/UX_FLOWS.md, walked like a person does and COUNTED: every tap and every field typed is one action.
  A flow that needs more actions than `MAX` declares fails: a step added by mistake is a regression like any other. The counts start
  from Today (what the installed app opens on). Scrolling is not an action; what the app does by itself (the scanner that reads) is not either.
*/

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

/** The declared maximum of each flow: the same numbers as the «Massimo» column of docs/UX_FLOWS.md. */
const MAX = {
  "1 mattina: peso": 2,
  "2a pasto dal piano": 1,
  "2b pasto abituale": 3,
  "2b-bis pasto ricorrente": 1,
  "2c pasto da zero": 4,
  "3a spesa: segna acquistato": 3,
  "3b spesa: aggiungi un extra dal negozio": 3,
  "4a dopo l'allenamento: registra la seduta": 2,
  "4b dopo l'allenamento: cibo di recupero": 2,
  "5 consultare Oggi": 0,
  "6 ripassare la settimana": 2,
  "7a correggere il peso di ieri": 4,
  "7b correggere un pasto segnato": 2,
  "8 alimento da codice a barre": 4,
} as const;

type Flow = keyof typeof MAX;

/** Walks a flow: does each action for real, counts it, photographs the step (E2E_SHOTS), and checks the total at the end. */
class Walk {
  private readonly steps: string[] = [];
  constructor(
    private readonly page: Page,
    private readonly flow: Flow,
  ) {}

  async tap(target: Locator, what: string): Promise<void> {
    await target.click();
    await this.did(`tocco: ${what}`);
  }

  async type(target: Locator, text: string, what: string): Promise<void> {
    await target.fill(text);
    await this.did(`scrivo: ${what}`);
  }

  private async did(step: string): Promise<void> {
    this.steps.push(step);
    await shot(this.page, `flow-${this.flow.split(" ")[0] ?? ""}-${String(this.steps.length)}`);
  }

  async done(): Promise<void> {
    await shot(this.page, `flow-${this.flow.split(" ")[0] ?? ""}-end`);
    test.info().annotations.push({ type: "actions", description: `${this.flow}: ${String(this.steps.length)} (max ${String(MAX[this.flow])}) — ${this.steps.join(" · ")}` });
    if (process.env["E2E_FLOWS"] === "1") console.log(`${this.flow}: ${String(this.steps.length)}`);
    expect(this.steps.length, `«${this.flow}» took ${this.steps.join(", ")}`).toBeLessThanOrEqual(MAX[this.flow]);
    expect(await noSidewaysScroll(this.page), `«${this.flow}» scrolls sideways`).toBe(true);
  }
}

const RECURRING = "00000000-0000-4000-8000-0000000002bc";

const part = (page: Page, name: string): Locator => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();
const nav = (page: Page, name: string): Locator => page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link", { name, exact: true });

/** Today, on the synthetic week of support/today-backup.ts. */
async function openToday(page: Page, extra: readonly Json[] = []): Promise<string[]> {
  const errors = watchErrors(page);
  await importBackup(page, todayBackup({ extra }));
  await page.goto("/");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");
  await expect(part(page, "Peso").getByLabel("Oggi (kg)")).toHaveValue("80,0");
  return errors;
}

test("1 morning: the weight", async ({ page }) => {
  const errors = await openToday(page);
  const walk = new Walk(page, "1 mattina: peso");
  await walk.type(page.getByLabel("Oggi (kg)"), "79,6", "il peso");
  await walk.tap(part(page, "Peso").getByRole("button", { name: "Salva 79,6 kg", exact: true }), "Salva");
  await expect(part(page, "Peso")).toContainText("Pesata di oggi salvata");
  await walk.done();
  expect(errors).toEqual([]);
});

test("2a a meal of the plan", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "2a pasto dal piano");
  await walk.tap(page.getByRole("button", { name: "Segna mangiato: Colazione" }), "Segna mangiato");
  await expect(part(page, "Prossimo pasto")).toContainText("Pranzo");
  await walk.done();
});

test("2b a usual food off the plan", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "2b pasto abituale");
  await walk.tap(page.getByRole("link", { name: "Ho mangiato altro" }), "Ho mangiato altro");
  await walk.tap(page.getByRole("dialog").getByRole("button", { name: "Latte di prova" }), "l'alimento");
  await walk.tap(page.getByRole("dialog").getByRole("button", { name: /^Registra in / }), "Registra");
  await expect(page.getByText(/^Registrato fuori piano/)).toBeVisible();
  await walk.done();
});

test("2b-bis a recurring meal of today", async ({ page }) => {
  await openToday(page, [
    record("recurring_meals", RECURRING, { id: RECURRING, name: "Cena veloce", slot: "dinner", weekdays: [0, 1, 2, 3, 4, 5, 6], refs: [{ kind: "food", foodId: ids.pasta, quantity: { amount: 80, unit: "g" } }] }),
  ]);
  const walk = new Walk(page, "2b-bis pasto ricorrente");
  await walk.tap(page.getByRole("button", { name: "Segna mangiato: Cena veloce" }), "Segna mangiato");
  await expect(page.getByRole("button", { name: "Segna mangiato: Cena veloce" })).toHaveCount(0);
  await expect(part(page, "Alimentazione")).toContainText("80 kcal");
  await walk.done();
});

test("2c a meal from nothing: its energy", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "2c pasto da zero");
  await walk.tap(page.getByRole("link", { name: "Ho mangiato altro" }), "Ho mangiato altro");
  await walk.tap(page.getByRole("dialog").getByRole("radio", { name: "Kcal libere" }), "Kcal libere");
  await walk.type(page.getByRole("dialog").getByLabel("Kcal", { exact: true }), "650", "le kcal");
  await walk.tap(page.getByRole("dialog").getByRole("button", { name: /^Registra in / }), "Registra");
  await expect(page.getByText(/^Registrato fuori piano/)).toBeVisible();
  await walk.done();
});

test("3a in the shop: tick what goes in the cart", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "3a spesa: segna acquistato");
  await walk.tap(nav(page, "Spesa"), "Spesa");
  await walk.tap(page.getByRole("link", { name: "Al supermercato" }), "Al supermercato");
  await walk.tap(page.getByRole("button", { name: "Pasta di prova" }), "la riga");
  await expect(page.getByText("Comprato: Pasta di prova. È in dispensa.")).toBeVisible();
  await walk.done();
});

test("3b in the shop: one more thing", async ({ page }) => {
  await openToday(page);
  await page.goto("/shopping/store");
  const walk = new Walk(page, "3b spesa: aggiungi un extra dal negozio");
  await walk.tap(page.getByRole("link", { name: "Aggiungi", exact: true }), "Aggiungi");
  await walk.type(page.getByRole("dialog").getByLabel(/^Nome/), "Spugne", "il nome");
  await walk.tap(page.getByRole("dialog").getByRole("button", { name: "Aggiungi prodotto" }), "Aggiungi");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Spugne" })).toBeVisible();
  await walk.done();
});

test("4 after the workout: the session, then the food", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "4a dopo l'allenamento: registra la seduta");
  await walk.tap(part(page, "Allenamento").getByRole("link", { name: "Registra una seduta già fatta" }), "Registra una seduta già fatta");
  await expect(page.getByRole("dialog").getByLabel("Durata (minuti)")).toHaveValue("30");
  await walk.tap(page.getByRole("dialog").getByRole("button", { name: "Registra", exact: true }), "Registra");
  await expect(page.getByText(/registrata\.$/)).toBeVisible();
  await walk.done();
  const food = new Walk(page, "4b dopo l'allenamento: cibo di recupero");
  await food.tap(nav(page, "Oggi"), "Oggi");
  await expect(part(page, "Allenamento")).toContainText("Fatto");
  await food.tap(page.getByRole("button", { name: "Segna mangiato: Colazione" }), "Segna mangiato");
  await expect(part(page, "Prossimo pasto")).toContainText("Pranzo");
  await food.done();
});

test("5 Today answers without a tap", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "5 consultare Oggi");
  await expect(part(page, "Alimentazione")).toContainText("Pianificato 480 kcal");
  await expect(part(page, "Allenamento")).toContainText("Lungo di prova");
  await expect(part(page, "Spesa")).toContainText("3 voci");
  await walk.done();
});

test("6 the week in review", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "6 ripassare la settimana");
  await walk.tap(nav(page, "Corpo"), "Corpo");
  await walk.tap(page.getByRole("link", { name: "Report", exact: true }), "Report");
  await expect(page.getByRole("navigation", { name: "Settimana" })).toBeVisible();
  await walk.done();
});

test("7 put a wrong figure right: yesterday's weight, a meal marked by mistake", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "7a correggere il peso di ieri");
  await walk.tap(nav(page, "Corpo"), "Corpo");
  await walk.tap(page.getByRole("button", { name: /^Correggi / }).first(), "la riga di ieri");
  await walk.type(page.getByLabel("Peso (kg)"), "80,4", "il peso giusto");
  await walk.tap(page.getByRole("button", { name: "Correggi", exact: true }), "Correggi");
  await expect(page.getByText("Pesata corretta.")).toBeVisible();
  await walk.done();

  // The plan opens on the week on a desktop, where a mark is changed from the sheet of the meal: the declared count is the phone's day view.
  if ((page.viewportSize()?.width ?? 0) >= 1200) return;
  await page.goto("/");
  await page.getByRole("button", { name: "Segna mangiato: Colazione" }).click();
  await expect(part(page, "Prossimo pasto")).toContainText("Pranzo");
  await page.reload();
  const meal = new Walk(page, "7b correggere un pasto segnato");
  await meal.tap(nav(page, "Cibo"), "Cibo");
  await meal.tap(page.locator('button[aria-pressed="true"]').first(), "la spunta");
  await expect(page.locator('button[aria-pressed="true"]')).toHaveCount(0);
  await meal.done();
});

test("8 a food from its bar code", async ({ page, context }) => {
  await installFakeOff(context, true);
  await openToday(page);
  const walk = new Walk(page, "8 alimento da codice a barre");
  await walk.tap(nav(page, "Cibo"), "Cibo");
  await walk.tap(page.getByRole("link", { name: "Alimenti", exact: true }), "Alimenti");
  await walk.tap(page.getByRole("link", { name: "Scansiona un prodotto", exact: true }), "Scansiona");
  await walk.tap(page.getByRole("button", { name: "Salva", exact: true }), "Salva");
  await expect(page).toHaveURL("/foods");
  await expect(page.getByRole("link", { name: "Pasta di semola finta" })).toBeVisible();
  await walk.done();
});

/*
  What was seen wrong while walking the flows, measured so that it does not come back.
*/

test("in the shop the message never covers «Finisci la spesa», and the way back starts at the page's left edge", async ({ page }) => {
  await openToday(page);
  await page.goto("/shopping/store");
  await page.getByRole("button", { name: "Pasta di prova" }).click();
  const message = page.getByRole("status").filter({ hasText: "Comprato: Pasta di prova" });
  await expect(message).toBeVisible();
  await message.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await message.boundingBox();
  const finish = await page.getByRole("link", { name: "Finisci la spesa" }).boundingBox();
  if (box === null || finish === null) throw new Error("not drawn");
  const apart = box.y + box.height <= finish.y || finish.y + finish.height <= box.y || box.x + box.width <= finish.x || finish.x + finish.width <= box.x;
  expect(apart, "the message and the main action do not overlap").toBe(true);
  const back = await page.locator("main").getByRole("link", { name: "Lista della spesa" }).locator("svg").boundingBox();
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(Math.abs((back?.x ?? 0) - (title?.x ?? 99)), "the chevron (drawn inside its box) starts at the title's left edge").toBeLessThanOrEqual(8);
});

test("the photo screen opened from the foods goes back to the foods, and nothing covers the field of the code", async ({ page }) => {
  // No camera: with one, the scanner reads the code and leaves this screen by itself.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto("/foods");
  await page.getByRole("link", { name: "Scansiona un prodotto", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cerca il codice" })).toHaveCount(0);
  const field = page.getByLabel("Scrivi il codice");
  await field.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const onTop = await field.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
  });
  expect(onTop, "the field is not covered").toBe(true);
  await page.locator("main header").getByRole("link", { name: "Alimenti", exact: true }).click();
  await expect(page).toHaveURL("/foods");
});
