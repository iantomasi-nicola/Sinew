import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { FAKE_BARCODE_JPEG, FAKE_CAMERA_ARGS, FAKE_CODE, FAKE_FRONT_JPEG } from "./support/fake-camera";
import { addKey, installFakeAi, installFakeOff, KEY } from "./support/fake-capture";

/*
  Scan and photo in a real browser at 390, 820 and 1440 px. The camera is Chromium's fake device playing a picture of an
  invented bar code; the network never is real: Open Food Facts and the AI are answered by Playwright from invented data,
  and the key typed in Settings is invented. No personal data anywhere.
*/

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways, `${where}: the page scrolls sideways by ${sideways}px`).toBeLessThanOrEqual(0);
}

/** Every button and link that is visible is at least 44 px high and wide (hidden file inputs are not buttons). */
async function expectTouchTargets(page: Page, where: string): Promise<void> {
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main button, main a[href], main summary"))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => {
        const box = el.getBoundingClientRect();
        // A link inside a sentence is not a target of its own.
        return (box.height < 44 || box.width < 44) && !(el.tagName === "A" && el.closest("p, li, dd") !== null && getComputedStyle(el).display === "inline");
      })
      .map((el) => `${el.tagName} "${el.textContent?.trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
  );
  expect(small, `${where}: targets under 44 px`).toEqual([]);
}

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  await expectNoSidewaysScroll(page, where);
  await expectTouchTargets(page, where);
}

/** The camera refuses: photos then come from the gallery (the fake camera would otherwise read the bar code by itself). */
async function denyCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
}

// ---------------------------------------------------------------- live camera

test("scans a bar code with the camera, finds the product on Open Food Facts and imports it", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, true);
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Scansiona" }).click();
  await expect(page).toHaveURL("/foods/photo");
  await expect(page.getByRole("heading", { level: 1, name: "Scansiona un prodotto", exact: true })).toBeVisible();
  await expect(page.locator("video")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`scan-${info.project.name}.png`) });
  await checkScreen(page, "scan screen");

  // The decoder reads the code by itself and the preview opens.
  await expect(page).toHaveURL(`/foods/off/${FAKE_CODE}`, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 2, name: /Pasta di semola finta/ })).toBeVisible();
  await page.getByRole("button", { name: "Modifica", exact: true }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // The camera is off once the code is read.
  const live = await page.evaluate(() => navigator.mediaDevices.enumerateDevices().then(() => document.querySelectorAll("video").length));
  expect(live).toBe(0);
  expect(errors).toEqual([]);
});

test("a code Open Food Facts does not know offers the photo of the label, or just the code", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, false);
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Prodotto senza dati");
  await page.getByRole("button", { name: "Scansiona" }).click();
  await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: info.outputPath(`scan-notfound-${info.project.name}.png`) });
  await checkScreen(page, "scan not found");
  // Without an AI key the next step is the key; with one it is the photo of the label (covered by the test below).
  await expect(page.getByRole("link", { name: "Aggiungi la chiave nelle Impostazioni" })).toBeVisible();
  await page.getByRole("button", { name: "Usa solo il codice" }).click();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByText(`Codice a barre inserito: ${FAKE_CODE}.`)).toBeVisible();
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // What was typed before is still there.
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Prodotto senza dati");
  await page.reload();
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // (the browser logs the 404 that the invented Open Food Facts answers on purpose)
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("without the camera permission it says so, puts the gallery forward, and a code in a gallery photo is looked up", async ({ page, context }, info) => {
  await installFakeOff(context, true);
  await denyCamera(page);
  await page.goto("/foods/photo");
  await expect(page.getByText("Permesso per la fotocamera negato")).toBeVisible();
  await expect(page.getByRole("button", { name: "Scatta" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`photo-denied-${info.project.name}.png`) });
  await checkScreen(page, "camera denied");
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_BARCODE_JPEG]);
  await expect(page).toHaveURL(`/foods/off/${FAKE_CODE}`);
});

test("several gallery photos: a drop adds them, a code in one of them goes to Open Food Facts first, the AI is one tap away when it is unknown", async ({ page, context }, info) => {
  await installFakeOff(context, false);
  await denyCamera(page);
  await addKey(page);
  await page.goto("/foods/photo");
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG]);
  await expect(page.getByText("1 foto pronta")).toBeVisible();
  await expect(page.getByText(/Non trovo un codice a barre in queste foto/)).toBeVisible();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_BARCODE_JPEG]);
  await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-unknown-code-${info.project.name}.png`) });
  await checkScreen(page, "unknown code with photos");
  await expect(page.getByRole("button", { name: "Leggi l'etichetta con l'AI" })).toBeVisible();
});

// ---------------------------------------------------------------- photo

test("without a key the photo screen says how to add one and the link opens the section", async ({ page }, info) => {
  await denyCamera(page);
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Foto o galleria" }).click();
  await page.getByRole("radio", { name: "Etichetta" }).check();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG]);
  await expect(page.getByText("Serve una chiave AI")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-nokey-${info.project.name}.png`) });
  await checkScreen(page, "photo without key");
  await page.getByRole("link", { name: "Aggiungi la chiave nelle Impostazioni" }).click();
  await expect(page).toHaveURL("/settings/ai");
  await expect(page.getByLabel("Chiave", { exact: true })).toBeVisible();
});

test("photos → AI → review with read and estimated values → editor, the code from the bars wins, and it saves", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context);
  await installFakeOff(context, false);
  await denyCamera(page);
  await addKey(page);

  await page.goto("/foods/new");
  await page.getByLabel("Note", { exact: true }).fill("Frollini al burro");
  await page.getByRole("button", { name: "Foto o galleria" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scansiona un prodotto", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Etichetta" }).check();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG, FAKE_BARCODE_JPEG]);
  // The code in the second photo is read on the device and looked up first; Open Food Facts does not know it, so the AI reads both photos.
  await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-ready-${info.project.name}.png`) });
  await checkScreen(page, "photo ready");

  ai.hold = true;
  await page.getByRole("button", { name: "Leggi l'etichetta con l'AI" }).click();
  await expect(page.getByText(/Leggo le foto con l'AI/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-sending-${info.project.name}.png`) });
  ai.hold = false;

  await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible();
  await expect(page).toHaveURL("/foods/photo/review");
  // The key went in a header, the two pictures in one request, the typed words as data.
  expect(ai.keys).toEqual([KEY]);
  expect(ai.bodies).toHaveLength(1);
  expect(ai.bodies[0]).toContain("Frollini al burro");
  expect((ai.bodies[0]?.match(/inline_data/g) ?? []).length).toBe(2);
  expect(page.url()).not.toContain(KEY);

  await expect(page.getByText("Letto dall'etichetta · da verificare").first()).toBeVisible();
  const review = page.getByRole("region", { name: "Proposte dalle foto" });
  await expect(review.getByText("Stimato").first()).toBeVisible();
  await expect(review.getByText("Scansionato")).toBeVisible();
  await expect(page.getByText("L'AI ha letto un codice diverso da quello scansionato: vale quello scansionato.")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-review-${info.project.name}.png`), fullPage: true });
  await checkScreen(page, "review");

  await page.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByText(/Applicate \d+ modifiche dalla foto/)).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Biscotti Frollini Finti");
  await expect(page.getByLabel("Codice a barre", { exact: true })).toHaveValue(FAKE_CODE);
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("452");
  await expect(page.getByLabel("Fibre (g)")).toHaveValue("2.1");
  await expect(page.getByText("Valori dall'etichetta")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Valori verificati" })).toHaveAttribute("aria-checked", "false");
  await page.screenshot({ path: info.outputPath(`photo-applied-${info.project.name}.png`), fullPage: true });

  // The result survives a reload (it is the draft of the form), then it saves like any food.
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("452");
  await expect(page.getByText(/Applicate \d+ modifiche dalla foto/)).toHaveCount(0);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Biscotti Frollini Finti»")).toBeVisible();
  // (the browser logs the 404 that the invented Open Food Facts answers on purpose for the unknown code)
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("stopping the AI keeps the photos; offline they wait on the device and go out when the connection is back", async ({ page, context }, info) => {
  const ai = await installFakeAi(context);
  await addKey(page);
  await denyCamera(page);
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Foto o galleria" }).click();
  await page.getByRole("radio", { name: "Etichetta" }).check();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG]);
  await expect(page.getByText("1 foto pronta")).toBeVisible();

  ai.hold = true;
  await page.getByRole("button", { name: "Leggi l'etichetta" }).click();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText("Interrotto. Le foto sono ancora qui.")).toBeVisible();
  await expect(page.getByText("1 foto pronta")).toBeVisible();
  ai.hold = false;

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button", { name: "Leggi l'etichetta" }).click();
  await expect(page.getByText("In attesa di connessione")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-waiting-${info.project.name}.png`) });
  await checkScreen(page, "waiting");
  const before = ai.bodies.length;

  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible({ timeout: 20_000 });
  expect(ai.bodies.length).toBe(before + 1);
});

// ---------------------------------------------------------------- the three modes


test("the label and product modes explain themselves and keep the shutter and the gallery on one row (live camera)", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, false);
  // The camera opens late: in the bar code mode it reads the invented code by itself and leaves the screen,
  // so the switch must happen before the first frame, whatever the load of the machine.
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => new Promise((resolve) => setTimeout(resolve, 2_000)).then(() => open(c));
  });
  await page.goto("/foods/photo");
  await page.getByRole("radio", { name: "Etichetta" }).check();
  await expect(page.getByRole("radiogroup", { name: "Cosa stai fotografando" })).toBeVisible();
  for (const [mode, help] of [
    ["Etichetta", /tabella dei valori nutrizionali/],
    ["Prodotto", /fronte della confezione/],
  ] as const) {
    await page.getByRole("radio", { name: mode }).check();
    await expect(page.getByText(help)).toBeVisible();
    await expect(page.locator("video")).toBeVisible();
    await page.screenshot({ path: info.outputPath(`modes-${mode}-${info.project.name}.png`), fullPage: true });
    await checkScreen(page, `mode ${mode}`);
  }
  const shutter = await page.getByRole("button", { name: "Scatta" }).boundingBox();
  const gallery = await page.getByRole("button", { name: "Dalla galleria" }).boundingBox();
  expect(Math.abs((shutter?.y ?? 0) - (gallery?.y ?? 99))).toBeLessThan(2);
  expect(Math.abs((shutter?.height ?? 0) - (gallery?.height ?? 99))).toBeLessThan(2);
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("the bar code mode is the first: its help, and the code typed inside the screen (a wrong check number is explained, a good one is looked up)", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, false);
  await denyCamera(page);
  await page.goto("/foods/photo");
  await expect(page.getByRole("radio", { name: "Codice a barre" })).toBeChecked();
  await expect(page.getByText(/lo leggo da solo/)).toBeVisible();
  await page.screenshot({ path: info.outputPath(`modes-barcode-${info.project.name}.png`), fullPage: true });
  await checkScreen(page, "bar code mode");
  await expect(page.getByRole("button", { name: "Cerca il codice" }), "nothing to search yet, no bar over the field").toHaveCount(0);
  await page.getByLabel("Scrivi il codice").fill("8001234567890");
  await page.getByRole("button", { name: "Cerca il codice" }).click();
  await expect(page.getByText(/L'ultima cifra non torna/)).toBeVisible();
  await page.getByLabel("Scrivi il codice").fill(FAKE_CODE);
  await page.getByRole("button", { name: "Cerca il codice" }).click();
  await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible();
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("«Photo of the label» in the values opens the label mode, reads, and comes back to the same draft; the editor has no typed-code or describe buttons", async ({ page, context }, info) => {
  const ai = await installFakeAi(context);
  await installFakeOff(context, false);
  await denyCamera(page);
  await addKey(page);
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Frollini miei");
  for (const gone of ["Scrivi il codice", "Descrivi con AI"]) await expect(page.getByRole("button", { name: gone })).toHaveCount(0);
  await page.getByRole("button", { name: "Foto dell'etichetta" }).click();
  await expect(page).toHaveURL("/foods/photo");
  await expect(page.getByRole("radio", { name: "Etichetta" })).toBeChecked();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG]);
  await page.getByRole("button", { name: "Leggi l'etichetta" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible();
  await expect(page.getByText(/^Risposta di .+ in \d+([.,]\d)? s$/)).toBeVisible();
  await page.screenshot({ path: info.outputPath(`label-review-${info.project.name}.png`), fullPage: true });
  await page.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Frollini miei");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("452");
  expect(ai.bodies.length).toBeGreaterThanOrEqual(1);
});
