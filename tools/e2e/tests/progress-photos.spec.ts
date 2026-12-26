import { pickDay } from "./support/pick-day";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Progress photos on SYNTHETIC pictures made inside the test (flat colours with a stripe, 600 x 800: nothing of a person).
  Worked out by hand: three photos are added (two front, one side, on three days of two months), so the list has two month
  groups (2 and 1 photos), the comparison starts with the oldest and the newest FRONT photo, and after a delete and an undo
  there are 3 again.
*/

const TILE = /(Fronte|Lato|Retro)$/;

async function picture(page: Page, colour: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    if (context === null) return "";
    context.fillStyle = fill;
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = "#ffffff";
    context.fillRect(100, 100, 80, 600);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  }, colour);
  return Buffer.from(base64, "base64");
}

async function checkPage(page: Page, name: string): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, name);
}

async function add(page: Page, view: "Fronte" | "Lato" | "Retro", day: string, colour: string): Promise<void> {
  await page.goto("/progress/photos?sheet=add");
  const dialog = page.getByRole("dialog", { name: "Nuova foto" });
  await dialog.getByRole("radio", { name: view }).check();
  await pickDay(dialog, day);
  await dialog.getByTestId("photo-gallery").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: await picture(page, colour) });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Foto aggiunta" })).toBeVisible();
}

test("empty state, privacy line, and access from Progress and the report", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/photos");
  await expect(page.getByRole("heading", { name: "Ancora nessuna foto" })).toBeVisible();
  await expect(page.getByText(/restano sul tuo dispositivo e nella tua cartella privata/i)).toBeVisible();
  await checkPage(page, "photos-1-empty");

  await page.goto("/progress");
  await page.getByRole("link", { name: "Apri le foto" }).click();
  await expect(page).toHaveURL(/\/progress\/photos$/);
  await page.goto("/report");
  await page.getByRole("link", { name: "Foto dei progressi" }).click();
  await expect(page).toHaveURL(/\/progress\/photos$/);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("add from the gallery, list by month, compare, delete with undo, reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/photos");
  await add(page, "Fronte", "2026-09-20", "#7a3b2e");
  await add(page, "Lato", "2026-10-05", "#2e7a4a");
  await add(page, "Fronte", "2026-10-28", "#7a6a2e");

  await expect(page.getByRole("heading", { name: /ottobre 2026/i })).toContainText("2 foto");
  await expect(page.getByRole("heading", { name: /settembre 2026/i })).toContainText("1 foto");
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(3);
  // The pictures are real thumbnails from the device, not placeholders.
  await expect(page.locator('[data-state="image"]')).toHaveCount(5);

  // The comparison starts with the oldest and the newest front photo: 38 days apart (10 days left of September + 28).
  const compare = page.getByTestId("compare");
  await expect(compare.locator("figcaption")).toHaveText([/20 set/, /28 ott/]);
  await expect(page.getByText("38 giorni tra le due foto")).toBeVisible();
  await page.getByLabel("Prima").selectOption({ index: 1 });
  await expect(compare.locator("figcaption").first()).toHaveText(/5 ott/);
  await expect(page.getByText("23 giorni tra le due foto")).toBeVisible();
  await checkPage(page, "photos-2-list");

  // Delete: two steps, then the way back.
  await page.getByRole("link", { name: /5 ott.*Lato/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('[data-state="image"]')).toBeVisible();
  await checkPage(page, "photos-3-detail");
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await dialog.getByRole("button", { name: "Elimina" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Foto eliminata" })).toBeVisible();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(2);
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(3);

  // Reload and offline: the records and the thumbnails are on the device.
  await page.reload();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(3);
  await expect(page.locator('[data-state="image"]')).toHaveCount(5);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(3);
  await expect(page.locator('[data-state="image"]')).toHaveCount(5);
  await context.setOffline(false);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("a file that is not a picture is explained and saves nothing; the picture never enters a record", async ({ page }) => {
  await page.goto("/progress/photos?sheet=add");
  const dialog = page.getByRole("dialog", { name: "Nuova foto" });
  await dialog.getByTestId("photo-gallery").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
  await expect(dialog.getByRole("alert")).toContainText("Non riesco a leggere questa immagine");
  await checkPage(page, "photos-4-unreadable");
  await page.goto("/progress/photos");
  await expect(page.getByRole("heading", { name: "Ancora nessuna foto" })).toBeVisible();

  await add(page, "Retro", "2026-10-10", "#2e4a7a");
  const record = await page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const names = indexedDB.databases();
        void names.then((all) => {
          const dbs = all.filter((d) => d.name !== undefined && d.name !== "sinew-photos");
          let text = "";
          let left = dbs.length;
          if (left === 0) resolve("");
          for (const info of dbs) {
            const open = indexedDB.open(info.name ?? "");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const stores = Array.from(db.objectStoreNames);
              let pending = stores.length;
              if (pending === 0) {
                left -= 1;
                if (left === 0) resolve(text);
              }
              for (const store of stores) {
                const all2 = db.transaction(store, "readonly").objectStore(store).getAll();
                all2.onsuccess = () => {
                  text += JSON.stringify(all2.result);
                  pending -= 1;
                  if (pending === 0) {
                    left -= 1;
                    if (left === 0) resolve(text);
                  }
                };
              }
            };
          }
        });
      }),
  );
  expect(record).toContain("progress_photos");
  expect(record).not.toContain("data:image");
  expect(record).not.toContain("iVBOR");
});

test("one photo per day and view: a new one takes the place of the older, and Undo brings it back (SNW-1102)", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/photos");
  await add(page, "Fronte", "2026-10-05", "#7a3b2e");
  await add(page, "Lato", "2026-10-05", "#2e7a4a");
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(2);

  // Same day and same view: the new picture replaces the old one (the side view of that day is left alone).
  await add(page, "Fronte", "2026-10-05", "#7a6a2e");
  await expect(page.getByRole("status").filter({ hasText: "ha preso il posto" })).toBeVisible();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(2);

  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("link", { name: TILE })).toHaveCount(2);
  await expect(page.getByRole("link", { name: /Fronte$/ })).toHaveCount(1);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("compare overlaid with a slider and a grid, and change the day and view of a saved photo with Undo (SNW-930)", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/progress/photos");
  await add(page, "Fronte", "2026-09-20", "#7a3b2e");
  await add(page, "Fronte", "2026-10-28", "#7a6a2e");

  await page.getByRole("radio", { name: "Sovrapposte" }).check();
  const overlay = page.getByTestId("overlay");
  await expect(overlay).toBeVisible();
  await expect(page.getByTestId("overlay-grid")).toHaveCount(0);
  await page.getByRole("switch", { name: "Griglia per allinearle" }).click();
  await expect(page.getByTestId("overlay-grid")).toBeVisible();
  const slider = page.getByRole("slider", { name: "Posizione del taglio tra le due foto" });
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("51");
  await checkPage(page, "photos-overlay");

  // Move the newest photo to the side view: the front list keeps one, the side gets it, and Undo puts it back.
  await page.getByRole("link", { name: /Fronte$/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Lato" }).check();
  await dialog.getByRole("button", { name: "Salva giorno e vista" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Foto spostata" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Lato$/ })).toHaveCount(1);
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("link", { name: /Lato$/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Fronte$/ })).toHaveCount(2);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});
