import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The two areas of the body (SNW-1741, SNW-1205): «Corpo» (check-in, progress, energy, report) and «Allenati» (week, session, calendar,
  log, records), one row of tabs each and no second level; «Altro» sits in the top bar. And the week of the meal plan: a swipe takes
  an entry away (touch only), a day is copied and pasted with Shift+C / Shift+V or from the day sheet, every step with «Annulla».
*/

const tabs = (page: Page) => page.getByRole("main").getByRole("navigation", { name: "Pagine della sezione" });

test("Corpo and Allenati each have one row of tabs; the page you are on is the only one marked, also inside the training area", async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  const body = ["Check-in", "Progressi", "Energia", "Report"];
  // On a desktop the pages are listed in the side menu instead of tabs on top.
  const row = info.project.name === "desktop" ? page.getByRole("navigation", { name: "Navigazione principale" }) : tabs(page);
  for (const name of body) await expect(row.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(row.getByRole("link", { name: "Settimana", exact: true })).toHaveCount(0);

  for (const [path, current] of [["/training", "Settimana"], ["/training/log", "Registro"], ["/training/records", "Massimali"], ["/workout", "Sessione"], ["/calendar", "Calendario"]] as const) {
    await page.goto(path);
    const links = row.getByRole("link", { name: current, exact: true });
    await expect(links).toHaveAttribute("aria-current", "page");
    await expect(row.locator("[aria-current=page]")).toHaveCount(info.project.name === "desktop" ? 2 : 1);
    // No second row of links under the title of the training screens.
    await expect(page.getByRole("main").getByRole("navigation")).toHaveCount(info.project.name === "desktop" ? 0 : 1);
  }
  await page.goto("/training/log");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await shot(page, "body-nav-train-log");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("the old race address leads to the week of Allenati", async ({ page }) => {
  await page.goto("/training/race");
  await expect(page).toHaveURL("/training");
});

test("the bottom bar has five destinations, «Altro» is in the top bar, and search-and-go finds every page", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  await expect(nav.getByRole("link")).toHaveCount(5);
  await expect(nav.getByRole("link", { name: "Allenati", exact: true })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Altro", exact: true }).click();
  await expect(page).toHaveURL("/more");
  await expect(page.getByRole("banner").getByRole("link", { name: "Altro", exact: true })).toHaveAttribute("aria-current", "page");
  await page.goto("/go");
  await page.getByRole("combobox").or(page.getByRole("textbox")).first().fill("Massimali");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/training/records");
});

test.describe("week of the meal plan", () => {
  test.use({ hasTouch: true });

  test("a swipe takes an entry away from the week, a short one does nothing, and «Annulla» puts it back", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the week is the desktop layout");
    await importBackup(page, kitchenBackup());
    await page.goto("/meals?view=week");
    const today = page.locator("article[data-today]");
    const eggs = today.getByRole("link", { name: /Uova di prova/ });
    await expect(eggs).toBeVisible();
    const row = today.locator("li", { has: page.getByRole("link", { name: /Uova di prova/ }) });
    await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    const start = box.x + box.width * 0.6;
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x: number): Promise<void> => {
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    };
    await touch("touchStart", start);
    for (const dx of [8, 16, 24]) await touch("touchMove", start - dx);
    await touch("touchEnd", 0);
    await expect(eggs).toBeVisible();
    await expect(page).not.toHaveURL(/sheet=item/);

    await touch("touchStart", start);
    for (const dx of [20, 50, 90, 130]) await touch("touchMove", start - dx);
    await expect(row.getByText("Togli", { exact: true })).toBeVisible();
    await expect(row).toHaveAttribute("data-armed", "");
    await shot(page, "body-nav-week-swipe");
    await touch("touchEnd", 0);
    await expect(page.getByText("Tolto dal piano: Uova di prova.")).toBeVisible();
    await expect(eggs).toHaveCount(0);
    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect(eggs).toBeVisible();
  });
});

test("week: Shift+C and Shift+V copy a day into another, and the day sheet does the same without the keyboard", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the week is the desktop layout");
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  // The empty day is found once by its name: after the paste it is no longer empty.
  const emptyName = (await page.locator("article[data-empty]").first().getAttribute("aria-label"))!;
  const empty = page.locator("article").and(page.getByLabel(emptyName, { exact: true }));
  await expect(today).toContainText("Pasta al sugo di prova");
  await page.locator("article[data-today] [data-plan-day]").focus();
  await page.keyboard.press("Shift+C");
  await expect(page.getByText(/^Copiato il giorno:/)).toBeVisible();
  await empty.locator("[data-plan-day]").focus();
  await page.keyboard.press("Shift+V");
  await expect(page.getByText(/^Incollato il giorno in/)).toBeVisible();
  await expect(empty).toContainText("Pasta al sugo di prova");
  await page.keyboard.press("Control+z");
  await expect(empty).not.toContainText("Pasta al sugo di prova");

  // Without keys: the day sheet of the other day pastes what was copied.
  await empty.getByRole("link", { name: /Copia, sposta, scambia/ }).click({ force: true });
  await page.getByRole("button", { name: /^Incolla il giorno copiato in:/ }).click();
  await expect(empty).toContainText("Pasta al sugo di prova");
  expect(await axeViolations(page)).toEqual([]);
});
