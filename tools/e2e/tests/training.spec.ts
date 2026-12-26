import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";
import { ids, SCRIPT, trainingBackup, weekDay } from "./support/training-backup";

/*
  The training screens in a real browser. The synthetic week of support/training-backup.ts is worked out by hand there:
    script 10m Z1 + 3 x (3m Z4 + 2m Z1) + 5m Z1 = 600 + 900 + 300 = 1800 s = 30 min, 8 bars
    this week 2 sessions, 1 h 30, 10 km;  critical pace of 400 m 1:15, 800 m 2:45, 5 km 20:00 = 4:05 /km
*/

const noise = (errors: string[]): string[] => errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"));

async function checks(page: import("@playwright/test").Page): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
}

test("creates a script, sees the preview, saves, reloads, finds it; moves it with undo; works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.goto("/training/new");
  await expect(page.getByRole("heading", { level: 1, name: "Nuovo allenamento" })).toBeVisible();
  await shot(page, "training-editor-empty");

  // Typing a script: the preview and what it says appear by themselves.
  await page.getByRole("textbox", { name: "Script" }).fill(SCRIPT);
  await expect(page.getByText(/Script valido/)).toBeVisible();
  await expect(page.getByRole("img", { name: /Anteprima dell'allenamento: 8 barre/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cosa dice questo script" })).toBeVisible();
  await page.getByRole("textbox", { name: "Titolo" }).fill("Soglia di prova");
  await shot(page, "training-editor-preview");
  await checks(page);

  // A structured edit: select the first step and make it longer; the text follows and the duration changes (900 + 900 + 300 = 2100 s = 35 min).
  await page.getByRole("list", { name: "Passi dello script" }).getByRole("button", { name: /10m Z1/ }).click();
  await page.getByRole("group", { name: "Passo selezionato" }).getByRole("textbox", { name: "Durata" }).fill("15:00");
  await page.getByRole("group", { name: "Passo selezionato" }).getByRole("button", { name: "Applica la durata" }).click();
  await expect(page.getByRole("textbox", { name: "Script" })).toHaveValue(/^15m Z1/);
  await expect(page.getByText("35 min").first()).toBeVisible();
  await page.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await expect(page.getByRole("textbox", { name: "Script" })).toHaveValue(SCRIPT);
  await shot(page, "training-editor-steps");

  // Save: it lands in the week, survives a reload.
  await page.getByRole("button", { name: "Crea allenamento" }).click();
  await expect(page).toHaveURL(/\/training/);
  const card = page.getByRole("link", { name: /^Soglia di prova(?!:)/ });
  await expect(card).toBeVisible();
  await expect(card).toContainText("30 min");
  await page.reload();
  await expect(page.getByRole("link", { name: /^Soglia di prova(?!:)/ })).toBeVisible();

  // Move it with its sheet; undo from the snackbar; the same after a reload.
  const today = page.locator("article[data-today]");
  await expect(today).toContainText("Soglia di prova");
  await page.getByRole("link", { name: "Soglia di prova: azioni" }).click();
  await shot(page, "training-sheet");
  const week = page.locator("article");
  await expect(week).toHaveCount(7);
  // The sheet is a modal dialog; its day strip is a group of radios, the day the workout is on cannot be chosen, and the button says verb and day.
  await expect(page.getByRole("dialog", { name: "Soglia di prova" })).toBeVisible();
  const strip = page.getByRole("radiogroup", { name: "A quale giorno" });
  await expect(strip.getByRole("radio")).toHaveCount(7);
  await expect(strip.locator("input:disabled")).toHaveCount(1);
  const target = (await strip.locator("input:not(:disabled)").first().getAttribute("aria-label")) ?? "";
  expect(target).not.toBe("");
  await expect(page.getByRole("button", { name: "Sposta", exact: true })).toBeDisabled();
  await strip.getByRole("radio", { name: target }).click();
  await expect(page.getByRole("button", { name: `Sposta a ${target}`, exact: true })).toBeEnabled();
  await checks(page);
  await page.getByRole("button", { name: `Sposta a ${target}`, exact: true }).click();
  await expect(page.getByText(/^Soglia di prova spostato a /)).toBeVisible();
  await expect(today).not.toContainText("Soglia di prova");
  await page.getByRole("button", { name: "Annulla", exact: true }).first().click();
  await expect(today).toContainText("Soglia di prova");
  await page.reload();
  await expect(today).toContainText("Soglia di prova");

  // Offline: the screen opens from the installed app, and a new script is saved on the device.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/training/new");
  await page.getByRole("textbox", { name: "Script" }).fill("30m Z2\n");
  await page.getByRole("textbox", { name: "Titolo" }).fill("Facile offline");
  await page.getByRole("button", { name: "Crea allenamento" }).click();
  await expect(page.getByRole("link", { name: /^Facile offline(?!:)/ })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("link", { name: /^Facile offline(?!:)/ })).toBeVisible();

  expect(noise(errors)).toEqual([]);
});

test("the week shows the planned workouts on their days, a day is copied, moved and swapped with undo", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup());
  await page.goto("/training");
  await expect(page.getByRole("heading", { level: 1, name: "Settimana" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(7);
  const monday = page.getByRole("article").nth(0);
  await expect(monday).toContainText("Lungo di prova");
  await expect(monday).toContainText("30 min");
  await expect(page.getByRole("article").nth(2)).toContainText("Forza di prova");
  await checks(page);
  await shot(page, "training-week");

  // Copy Monday onto Tuesday with the day sheet.
  await page.goto(`/training?sheet=day&date=${weekDay(0)}`);
  await page.getByRole("radiogroup", { name: "Con quale giorno" }).locator("input:not(:disabled)").first().click();
  await shot(page, "training-day-sheet");
  await checks(page);
  await page.getByRole("button", { name: /^Copia a / }).click();
  await expect(page.getByText(/^Copiato /)).toBeVisible();
  await expect(page.getByRole("article").nth(1)).toContainText("Lungo di prova");
  for (let round = 0; round < 2; round += 1) {
    await page.getByRole("button", { name: /^Annulla: copia/ }).click();
    await expect(page.getByRole("article").nth(1)).not.toContainText("Lungo di prova");
    await page.getByRole("button", { name: /^Ripeti: copia/ }).click();
    await expect(page.getByRole("article").nth(1)).toContainText("Lungo di prova");
  }
  await page.reload();
  await expect(page.getByRole("article").nth(1)).toContainText("Lungo di prova");

  // Swap Wednesday and Thursday.
  await page.goto(`/training?sheet=day&date=${weekDay(2)}`);
  await page.getByRole("radio", { name: "Scambia" }).check();
  await page.getByRole("radiogroup", { name: "Con quale giorno" }).getByRole("radio", { name: /^gio / }).click();
  await page.getByRole("button", { name: /^Scambia con gio / }).click();
  await expect(page.getByText(/^Scambiati /)).toBeVisible();
  await expect(page.getByRole("article").nth(2)).not.toContainText("Forza di prova");
  await expect(page.getByRole("article").nth(3)).toContainText("Forza di prova");
  expect(noise(errors)).toEqual([]);
});

test("the workout sheet: a modal dialog with the origin, keyboard and Back/Escape close it, the time is tidied, the removal asks first", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup({ withIntervals: true }));
  await page.goto("/training");
  // Back closes the sheet (it is a route), and so does Escape.
  await page.getByRole("link", { name: "CALIS: azioni" }).click();
  const dialog = page.getByRole("dialog", { name: "CALIS" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/sheet=workout/);
  await page.goBack();
  await expect(dialog).toBeHidden();
  await page.getByRole("link", { name: "CALIS: azioni" }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/sheet=/);

  // The origin is a badge with its sentence; the details are a list of terms and values.
  await page.getByRole("link", { name: "CALIS: azioni" }).click();
  await expect(dialog.getByText("intervals.icu").first()).toBeVisible();
  await expect(dialog.getByText("Pianificato su intervals.icu: Sinew lo legge soltanto.")).toBeAttached();
  await expect(dialog.locator("dt")).toHaveText(["Giorno", "Sport", "Durata"]);
  await checks(page);
  await shot(page, "training-sheet-icu");

  // The arrows move the day inside the strip (the browser's own radio behaviour), the time is tidied, the button says verb and day.
  const strip = dialog.getByRole("radiogroup", { name: "A quale giorno" });
  await strip.locator("input:not(:disabled)").first().click();
  const first = await strip.locator("input:checked").getAttribute("aria-label");
  await page.keyboard.press("ArrowRight");
  const second = await strip.locator("input:checked").getAttribute("aria-label");
  expect(second).not.toBe(first);
  const time = dialog.getByRole("textbox", { name: "Orario (facoltativo)" });
  await time.fill("1830");
  await time.blur();
  await expect(time).toHaveValue("18:30");
  await time.fill("25:00");
  await expect(dialog.getByRole("alert")).toHaveText("Orario non valido.");
  await time.fill("18:30");
  await dialog.getByRole("button", { name: `Sposta a ${second ?? ""}`, exact: true }).click();
  await expect(page.getByText(/^CALIS spostato a /)).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: "CALIS" })).toContainText("18:30");

  // Removing asks first: Cancel keeps it, the second step removes it, Undo brings it back.
  await page.getByRole("link", { name: "CALIS: azioni" }).click();
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await expect(dialog.getByRole("group", { name: "Eliminare «CALIS»?" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
  await checks(page);
  await shot(page, "training-sheet-confirm");
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("link", { name: /^CALIS(?!:)/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await expect(page.getByText("CALIS eliminato.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^CALIS(?!:)/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).first().click();
  await expect(page.getByRole("link", { name: /^CALIS(?!:)/ })).toBeVisible();
  expect(noise(errors)).toEqual([]);
});

test("a workout dragged onto another day moves, and Undo takes it back", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "dragging is a desktop interaction; phone and tablet use the sheet");
  await importBackup(page, trainingBackup());
  await page.goto("/training");
  const monday = page.getByRole("article").nth(0);
  const tuesday = page.getByRole("article").nth(1);
  await expect(monday).toContainText("Lungo di prova");
  await monday.locator("li").first().dragTo(tuesday);
  await expect(page.getByText(/^Lungo di prova spostato a /)).toBeVisible();
  await expect(tuesday).toContainText("Lungo di prova");
  await page.getByRole("button", { name: /^Annulla: sposta/ }).first().click();
  await expect(monday).toContainText("Lungo di prova");
});

test("a script with errors says where, will not save, and keeps what was typed after a reload", async ({ page }) => {
  await page.goto("/training/new");
  await page.getByRole("textbox", { name: "Script" }).fill("10m Z1\n10m Z9\n");
  await expect(page.getByText("Riga 2, colonna", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Vai a riga 2/ })).toBeVisible();
  await shot(page, "training-editor-errors");
  await checks(page);
  await page.getByRole("button", { name: "Crea allenamento" }).click();
  await expect(page.getByText("Correggi gli errori dello script prima di salvare.")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Bozza ripristinata/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Script" })).toHaveValue("10m Z1\n10m Z9\n");
  await page.getByRole("button", { name: "Scarta le modifiche" }).click();
  await expect(page.getByRole("textbox", { name: "Script" })).toHaveValue("");
});

test("a strength script: the preview, the explanation with what is unknown, and the references that make it known", async ({ page }) => {
  await page.goto("/training/new?sport=strength");
  await page.getByRole("button", { name: "Inserisci un esempio" }).click();
  await expect(page.getByText(/Script valido/)).toBeVisible();
  await expect(page.getByText(/serie a ripetizioni senza durata/)).toBeVisible();
  await shot(page, "training-editor-strength");
  await page.locator("summary", { hasText: "Riferimenti e tempi" }).click();
  await page.getByRole("textbox", { name: "Secondi per ripetizione" }).fill("3");
  await page.getByRole("textbox", { name: "Secondi per ripetizione" }).blur();
  await expect(page.getByText(/serie a ripetizioni senza durata/)).toHaveCount(0);
});

test("the log lists what was done once, shows the week, and the detail of an activity and of a live session", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup());
  await page.goto("/training/log");
  await expect(page.getByRole("heading", { level: 1, name: "Registro" })).toBeVisible();
  const list = page.getByRole("list", { name: "Registro" });
  // One session and two activities (this week's run and an older one, so the week and the four weeks differ): the intervals.icu copy of the same run is hidden and counted.
  await expect(list.getByRole("link")).toHaveCount(3);
  await expect(page.getByText(/1 registrazione della stessa seduta è nascosta/)).toBeVisible();
  await expect(page.getByText("1 h 30")).toBeVisible();
  await checks(page);
  await shot(page, "training-log");
  await list.getByRole("link", { name: "Corsa" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Corsa" })).toBeVisible();
  // 3600 s over 10 km = 6:00 /km, derived.
  await expect(page.getByText("6:00")).toBeVisible();
  await shot(page, "training-log-activity");
  await page.goto("/training/log");
  await page.getByRole("list", { name: "Registro" }).getByRole("link", { name: "Squat di prova" }).click();
  await expect(page.getByText("1 di 3 serie").first()).toBeVisible();
  await expect(page.getByText("480,0")).toBeVisible();
  await checks(page);
  await shot(page, "training-log-session");
  expect(noise(errors)).toEqual([]);
});

test("logs a session by hand with undo, and it survives a reload", async ({ page }) => {
  await page.goto("/training/log?sheet=add");
  await page.getByRole("textbox", { name: "Durata (minuti)" }).fill("45");
  await page.getByRole("textbox", { name: /Distanza \(km\)/ }).fill("7,5");
  await shot(page, "training-log-add");
  await page.getByRole("button", { name: "Registra" }).click();
  const list = page.getByRole("list", { name: "Registro" });
  await expect(list.getByRole("link", { name: "Corsa" })).toBeVisible();
  await page.reload();
  await expect(list.getByRole("link", { name: "Corsa" })).toBeVisible();
});

test("records, critical pace and goals: measured values with their provenance, and the lower threshold is said to be unavailable", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup());
  await page.goto("/training/records");
  const list = page.getByRole("list", { name: "Massimali e record" });
  await expect(list.getByText("Trazioni")).toBeVisible();
  await expect(list.getByText("Misurato")).toHaveCount(4);
  await checks(page);
  await shot(page, "training-records");

  // A new record with a time written as minutes and seconds.
  await page.getByRole("link", { name: "Aggiungi un massimale" }).click();
  await page.getByRole("combobox", { name: "Tipo" }).selectOption("best-time");
  await page.getByRole("textbox", { name: "Esercizio o distanza" }).fill("10 km");
  await page.getByRole("textbox", { name: "Tempo" }).fill("41:30");
  await shot(page, "training-records-add");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(list.getByText("10 km")).toBeVisible();
  await expect(list).toContainText("41:30");

  await page.getByText("Zone di corsa", { exact: true }).focus(); // by keyboard: the snackbar of the saved record sits over it for a moment
  await page.keyboard.press("Enter");
  // 400 m / 800 m / 5 km / 10 km: the fit moves a little, but the page is there with its limits.
  await expect(page.getByText("Ritmo critico")).toBeVisible();
  await expect(page.getByText(/serve una decisione/).first()).toBeVisible();
  await checks(page);
  await shot(page, "training-zones");

  await expect(page.getByText("Nessun obiettivo di allenamento")).toBeVisible();
  await page.getByRole("link", { name: "Nuovo obiettivo" }).click();
  await page.getByRole("combobox", { name: "Tipo" }).selectOption("time");
  await page.getByRole("textbox", { name: "Da", exact: true }).fill("25");
  await page.getByRole("textbox", { name: "A", exact: true }).fill("18");
  await page.getByRole("textbox", { name: /Unità/ }).fill("min");
  // Without the exercise or the distance a goal cannot be measured: the form asks for it.
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("alert")).toContainText("a quale esercizio o distanza");
  await page.getByRole("textbox", { name: /Esercizio o distanza/ }).fill("5 km");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("list", { name: "Obiettivi" })).toContainText("≤ 18 min");
  // The best 5 km (20:00) was before the goal started: 20 min is where it stands, (20 - 25) / (18 - 25) = 71 %.
  await expect(page.getByRole("list", { name: "Obiettivi" })).toContainText("ora 20 min (71%)");
  await shot(page, "training-goals");
  await checks(page);
  expect(noise(errors)).toEqual([]);
});

test("a record can be corrected (value and day), and Annulla brings the old value back (SNW-448)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, trainingBackup());
  await page.goto("/training/records");
  const list = page.getByRole("list", { name: "Massimali e record" });
  await expect(list).toContainText("12 rip");
  await list.getByRole("link", { name: "Trazioni" }).click();
  await page.getByRole("link", { name: "Modifica", exact: true }).click();
  // The kind and the subject name the record: they are not editable, the value and the day are.
  await expect(page.getByRole("textbox", { name: "Esercizio o distanza" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Ripetizioni" }).fill("14");
  await shot(page, "training-records-edit");
  await checks(page);
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(list).toContainText("14 rip");
  await expect(list).not.toContainText("12 rip");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(list).toContainText("12 rip");
  expect(noise(errors)).toEqual([]);
});

test("critical pace is 4:05 /km on the three best times of the registry's vector", async ({ page }) => {
  await importBackup(page, trainingBackup());
  await page.goto("/training/records?tab=zones");
  await expect(page.getByText("4:05 /km", { exact: true })).toBeVisible();
  await expect(page.getByText("Derivato").first()).toBeVisible();
});

test("the keyboard reaches the workouts of the week and the editor", async ({ page }) => {
  await importBackup(page, trainingBackup());
  await page.goto("/training");
  // The week is drawn from the data: wait for it, then walk the tab order until the workout is reached (a cap keeps a broken order from looping).
  await expect(page.getByText("Lungo di prova").first()).toBeVisible();
  let reached = false;
  for (let i = 0; i < 120 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? "");
    reached = name.includes("Lungo di prova");
  }
  expect(reached).toBe(true);
  await page.goto("/training/new");
  await expect(page.getByRole("textbox", { name: "Script" })).toBeVisible();
  await page.getByRole("textbox", { name: "Script" }).focus();
  await expect(page.getByRole("textbox", { name: "Script" })).toBeFocused();
});

test("pictures of the training screens in every palette (only with E2E_SHOTS and E2E_PALETTES set)", async ({ page }, info) => {
  const dir = process.env["E2E_SHOTS"];
  const palettes = (process.env["E2E_PALETTES"] ?? "").split(",").filter((p) => p !== "");
  test.skip(dir === undefined || palettes.length === 0, "set E2E_SHOTS and E2E_PALETTES to take the palette pictures");
  test.setTimeout(120_000);
  await importBackup(page, trainingBackup());
  const screens: readonly (readonly [string, string])[] = [
    ["week", "/training"],
    ["editor", `/training/${ids.lungo}`],
    ["log", "/training/log"],
    ["records", "/training/records"],
    ["zones", "/training/records?tab=zones"],
  ];
  for (const palette of palettes) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of screens) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.screenshot({ path: `${dir ?? "."}/${info.project.name}-${palette}-${name}.png`, fullPage: true });
    }
  }
});
