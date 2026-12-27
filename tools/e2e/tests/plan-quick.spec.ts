import { expect, test, type Locator, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The quick actions of the Meal Plan, on the synthetic week of support/kitchen-backup.ts (day 0 is today: eggs at breakfast, the pasta
  recipe at lunch, nothing at dinner or snack): take an entry away with Delete or a swipe, empty a meal or a day in one step, move around
  with the arrows, copy / paste / add / swap from the keyboard, swap meals and days by dragging. Every removal has its «Annulla».
*/

const meal = (page: Page, name: string): Locator => page.locator("section", { has: page.getByRole("heading", { name, exact: true }) });

test("keys: arrows move between entries and meals, A, C, V, S and Delete act on the focused one, with undo, reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
  const pasta = page.getByRole("link", { name: "Pasta al sugo di prova", exact: true });
  await expect(pasta).toBeVisible();

  // Arrows move the focus in reading order: eggs, pasta, then the empty dinner and snack, and back.
  await eggs.focus();
  await page.keyboard.press("ArrowDown");
  await expect(pasta).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("link", { name: "Aggiungi alimento a Cena" }).first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(pasta).toBeFocused();
  expect(await noSidewaysScroll(page)).toBe(true);

  // C on the lunch, then V on the (empty) dinner: the entry is pasted there; Ctrl+Z takes it back.
  await page.keyboard.press("c");
  await expect(page.getByText(/^Copiato: Pranzo/)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("v");
  await expect(page.getByText(/^Incollato in Cena/)).toBeVisible();
  await expect(meal(page, "Cena")).toContainText("Pasta al sugo di prova");
  await page.keyboard.press("Control+z");
  await expect(meal(page, "Cena")).not.toContainText("Pasta al sugo di prova");

  // A opens the add sheet for the focused meal; Back closes it.
  await pasta.focus();
  await page.keyboard.press("a");
  await expect(page).toHaveURL(/sheet=add&slot=lunch/);
  await page.goBack();
  await expect(page).not.toHaveURL(/sheet=/);

  // S opens the swap-meals sheet with that meal already chosen.
  await pasta.focus();
  await page.keyboard.press("s");
  await expect(page.getByRole("radio", { name: "Scambia pasti" })).toBeChecked();
  await expect(page.getByRole("radiogroup", { name: "Questo pasto" }).getByRole("radio", { name: "Pranzo" })).toBeChecked();
  await page.goBack();

  // Delete takes the entry away, no question; the focus moves on; «Annulla» puts it back.
  await eggs.focus();
  await page.keyboard.press("Delete");
  await expect(page.getByText("Tolto dal piano: Uova di prova.")).toBeVisible();
  await expect(eggs).toHaveCount(0);
  await expect(pasta).toBeFocused();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(eggs).toBeVisible();

  // Shift+Delete empties the focused meal in ONE step; one «Annulla» brings it back; the day's other meals are untouched.
  await pasta.focus();
  await page.keyboard.press("Shift+Delete");
  await expect(page.getByText(/^Svuotato: Pranzo/)).toBeVisible();
  await expect(pasta).toHaveCount(0);
  await expect(eggs).toBeVisible();
  await page.reload();
  await expect(pasta).toHaveCount(0);

  // Offline the removal is saved on the device all the same.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/meals?view=day");
  await eggs.focus();
  await page.keyboard.press("Delete");
  await expect(eggs).toHaveCount(0);
  await context.setOffline(false);
  await page.reload();
  await expect(eggs).toHaveCount(0);
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("what is eaten stays: a key and a sweep keep it and say so; the day sheet empties the rest in one step", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  await page.getByRole("button", { name: "Segna mangiato" }).first().click();
  await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
  await eggs.focus();
  await page.keyboard.press("Delete");
  await expect(page.getByText("Uova di prova è già mangiato: aprilo per toglierlo.")).toBeVisible();
  await expect(eggs).toBeVisible();
  await page.keyboard.press("Shift+Delete");
  await expect(page.getByText(/^In Colazione .* restano tutte le voci/)).toBeVisible();

  // The whole day: the eaten eggs stay, the pasta goes, one «Annulla».
  await page.goto("/meals?view=day&sheet=day");
  await expect(page.getByRole("button", { name: "Svuota il giorno" })).toBeVisible();
  await shot(page, "plan-quick-day-sheet");
  await page.getByRole("button", { name: "Svuota il giorno" }).click();
  await expect(page.getByText(/Tolta 1 voce\. 1 restano perché già mangiate o bloccate\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Pasta al sugo di prova", exact: true })).toHaveCount(0);
  await expect(eggs).toBeVisible();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("link", { name: "Pasta al sugo di prova", exact: true })).toBeVisible();

  // The meal menu has «Svuota» and the swap entry too.
  await page.goto("/meals?view=day&sheet=meal&slot=lunch");
  await expect(page.getByRole("button", { name: "Svuota Pranzo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Scambia con un altro pasto" })).toBeVisible();
  await shot(page, "plan-quick-meal-sheet");
  await page.getByRole("button", { name: "Svuota Pranzo" }).click();
  await expect(page.getByRole("link", { name: "Pasta al sugo di prova", exact: true })).toHaveCount(0);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("swipe: a row follows the finger over «Togli» and goes past the threshold; a short swipe changes nothing and opens nothing", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const eggs = page.getByRole("link", { name: "Uova di prova", exact: true });
  await expect(eggs).toBeVisible();
  const row = page.locator("li", { has: eggs });
  await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  // The finger starts on the text of the row (the buttons at its end keep their own touch).
  const start = box.x + box.width * 0.5;
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x: number): Promise<void> => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  };

  // A short swipe: nothing is removed and the entry does not open.
  await touch("touchStart", start);
  for (const dx of [10, 20, 30, 40]) await touch("touchMove", start - dx);
  await touch("touchEnd", 0);
  await expect(eggs).toBeVisible();
  await expect(page).not.toHaveURL(/sheet=item/);
  // At rest nothing of the backdrop shows around the row.
  await expect(row.locator("span[aria-hidden]").first()).toBeHidden();

  // A long one: held half way it shows «Togli» behind the row (looked at by eye), released it removes the entry with an undo.
  await touch("touchStart", start);
  for (const dx of [20, 60, 110, 150]) await touch("touchMove", start - dx);
  await expect(row.getByText("Togli", { exact: true })).toBeVisible();
  await expect(row).toHaveAttribute("data-armed", "");
  await shot(page, "plan-quick-swipe");
  await touch("touchEnd", 0);
  await expect(page.getByText("Tolto dal piano: Uova di prova.")).toBeVisible();
  await expect(eggs).toHaveCount(0);
  await expect(page).not.toHaveURL(/sheet=item/);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(eggs).toBeVisible();
  await page.reload();
  await expect(eggs).toBeVisible();
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
});

test("week: a meal dragged onto another swaps them and a day dragged with Shift swaps with another, each saying so on the target, with undo", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "dragging is a pointer gesture of the desktop layout");
  // The days are rows: with the full ones above it, the empty day can lie below the fold, where a drag gets no events. A tall window keeps all seven in view on every weekday.
  await page.setViewportSize({ width: 1440, height: 2400 });
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=week");
  const today = page.locator("article[data-today]");
  await expect(today).toContainText("Pasta al sugo di prova");
  const cell = (name: string): Locator => today.locator("section", { has: page.getByRole("heading", { name, exact: true }) });
  const head = (name: string): Locator => cell(name).locator('[draggable="true"]').first();

  // Lunch dragged onto breakfast: the target says «Scambia con Colazione …» while it is over.
  const from = (await head("Pranzo").boundingBox())!;
  const to = (await cell("Colazione").boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(cell("Colazione")).toHaveAttribute("data-drop-label", /^Scambia con Colazione/);
  await shot(page, "plan-quick-drag-meal");
  await page.mouse.up();
  await expect(page.getByText("Scambiati: Pranzo ↔ Colazione.")).toBeVisible();
  await expect(cell("Colazione")).toContainText("Pasta al sugo di prova");
  await page.getByRole("button", { name: /^Annulla: scambia/ }).first().click();
  await expect(cell("Colazione")).toContainText("Uova di prova");

  // A day dragged onto an empty day moves it; with Shift held the target says «Scambia con …» (swap).
  // The empty day NEXT to today: the days are rows, and a far one (Monday when today is Thursday) lies outside the viewport, where a drag gets no events.
  const nearest = await page.evaluate(() => {
    const days = Array.from(document.querySelectorAll("article[aria-label]"));
    const at = days.findIndex((d) => d.hasAttribute("data-today"));
    const empties = days.map((d, i) => ({ label: d.getAttribute("aria-label") ?? "", i, empty: d.hasAttribute("data-empty") })).filter((d) => d.empty);
    empties.sort((a, b) => Math.abs(a.i - at) - Math.abs(b.i - at));
    return empties[0]?.label ?? null;
  });
  expect(nearest).not.toBeNull();
  const empty = page.getByRole("article", { name: nearest! });
  // Both ends of the drag in view at once, whatever the weekday.
  await empty.scrollIntoViewIfNeeded();
  await today.scrollIntoViewIfNeeded();
  // The day is grabbed by its name («LUN 28», a link to the day): the natural handle, and one that used to drag the link instead of the day.
  const handle = (await today.getByRole("heading", { level: 2 }).first().boundingBox())!;
  const dayTo = (await empty.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(dayTo.x + dayTo.width / 2, dayTo.y + 8, { steps: 12 });
  // The browser fires «dragover» (what makes the target say what it would do) on a move INSIDE an element it has already entered; whether the last step of the path above ends in a new element or not depends on the distance, that is on the weekday. A small move on the target, like a hand that does not stop, makes it the same every day.
  await page.mouse.move(dayTo.x + dayTo.width / 2 + 5, dayTo.y + 9, { steps: 3 });
  await expect(empty).toHaveAttribute("data-drop-label", /^Sposta su /);
  await page.keyboard.down("Shift");
  await page.mouse.move(dayTo.x + dayTo.width / 2 + 3, dayTo.y + 10, { steps: 2 });
  await expect(empty).toHaveAttribute("data-drop-label", /^Scambia con /);
  await shot(page, "plan-quick-drag-day");
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(page.getByText(/^Scambiati: /).first()).toBeVisible();
  await expect(today).not.toContainText("Pasta al sugo di prova");
  await page.getByRole("button", { name: /^Annulla: scambia/ }).first().click();
  await expect(today).toContainText("Pasta al sugo di prova");
});

test("the key list explains the keys of the plan, and the screen has no sideways scroll, no accessibility violation, no small target", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=keys");
  await expect(page.getByRole("heading", { name: "Sulla voce o sul pasto selezionato" })).toBeVisible();
  await expect(page.getByText("Togli la voce selezionata (si può annullare)")).toBeVisible();
  await shot(page, "plan-quick-keys");
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // The hint under the week: short lines, never a last line of one word.
  await page.goto("/meals?view=week");
  await expect(page.getByText(/^Trascina un giorno o un alimento/)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const measureWidows = (): Promise<(string | null)[]> =>
    page.evaluate(() =>
    Array.from(document.querySelectorAll("p"))
      .filter((p) => (p.textContent ?? "").trim().split(/\s+/).length >= 4 && p.children.length === 0)
      .filter((p) => {
        const text = p.firstChild;
        if (text === null || text.nodeType !== Node.TEXT_NODE) return false;
        const value = text.textContent ?? "";
        const end = value.trimEnd().length;
        const start = value.lastIndexOf(" ", end - 1) + 1;
        const before = value.lastIndexOf(" ", start - 2) + 1;
        const rect = (from: number, to: number): DOMRect => {
          const r = document.createRange();
          r.setStart(text, from);
          r.setEnd(text, to);
          return r.getBoundingClientRect();
        };
        return rect(start, end).top - rect(before, start - 1).top > 4;
      })
      .map((p) => p.textContent),
    );
  // Measured once the page has settled (fonts and layout), not on the first frame.
  await expect.poll(measureWidows).toEqual([]);
  await shot(page, "plan-quick-week-hint");
  await page.goto("/meals?view=day");
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  await shot(page, "plan-quick-day");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
});
