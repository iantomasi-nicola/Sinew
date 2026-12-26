import { expect, test } from "./support/test";
import type { Json } from "@sinew/data";
import { backupWith } from "./support/backup-file";
import { dayAt, nowMs } from "./support/clock";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/* The structured editor of a script (SNW-444): strength steps in numbers, the time of the whole script scaled, a step taken out of its block. */
const SCRIPT = "10m Z1\n3x (4m Z4, 2m Z1)\n3x8 Squat 60kg rest 90s";

test("a strength step is edited in numbers, the time is scaled by 10 %, a step leaves its block; each with Annulla", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/training/new");
  const script = page.getByRole("textbox", { name: "Script" });
  await script.fill(SCRIPT);
  await expect(page.getByText(/Script valido/)).toBeVisible();
  const steps = page.getByRole("list", { name: "Passi dello script" });
  const panel = page.getByRole("group", { name: "Passo selezionato" });

  // Strength: 4 sets with 70 kg and 2 minutes of rest.
  await steps.getByRole("button", { name: /Squat/ }).click();
  await panel.getByRole("textbox", { name: "Serie" }).fill("4");
  await panel.getByRole("textbox", { name: "Carico (kg)" }).fill("70");
  await panel.getByRole("textbox", { name: "Recupero" }).fill("2:00");
  await shot(page, "training-steps-strength");
  await panel.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(script).toHaveValue(/4x8 Squat \+70kg rest 2m/);
  await page.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await expect(script).toHaveValue(SCRIPT);

  // Scale: +10 % rounded to 15 s; the strength line stays as prescribed.
  await page.getByText("Scala la durata", { exact: true }).click();
  await page.getByRole("button", { name: "+10%", exact: true }).click();
  await expect(script).toHaveValue(/^11m Z1\n3x \(\n {2}4m30s Z4\n {2}2m15s Z1\n\)\n3x8 Squat \+60kg rest 1m30s/);
  await shot(page, "training-steps-scale");
  await page.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await expect(script).toHaveValue(SCRIPT);

  // Out of the block: the second step of the repeat goes after it.
  await steps.getByRole("button", { name: /2m Z1/ }).click();
  await panel.getByRole("button", { name: "Fuori dal blocco" }).click();
  await expect(script).toHaveValue(/3x \(\n {2}4m Z4\n\)\n2m Z1\n/);
  // At the top level there is no block to leave: no such button.
  await steps.getByRole("button", { name: /10m Z1/ }).click();
  await expect(panel.getByRole("button", { name: "Fuori dal blocco" })).toHaveCount(0);

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);
  expect(errors).toEqual([]);
});

/* The reference values are a synced record now (SNW-445): the ones an older version kept on the device move into it, and a change survives a reload. */
interface StoredReferences { readonly ftpWatts?: number; readonly hrBpm?: number }

async function storedReferences(page: import("@playwright/test").Page): Promise<StoredReferences | null> {
  return page.evaluate(
    () =>
      new Promise<StoredReferences | null>((resolve, reject) => {
        const open = indexedDB.open("sinew");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("records").objectStore("records").getAll();
          all.onsuccess = () => {
            const row = (all.result as { collection: string; deleted: boolean; data: StoredReferences }[]).find((r) => r.collection === "script_references" && !r.deleted);
            open.result.close();
            resolve(row?.data ?? null);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

test("the editor's reference values move from the device into a record, and a change is still there after a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/training/new");
  await page.evaluate(() => localStorage.setItem("sinew.training.references", JSON.stringify({ ftpWatts: 250 })));
  await page.reload();
  await page.getByText("Riferimenti e tempi", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: /FTP/ })).toHaveValue("250");
  await expect.poll(() => storedReferences(page)).toEqual({ ftpWatts: 250 });
  expect(await page.evaluate(() => localStorage.getItem("sinew.training.references"))).toBeNull();

  const hr = page.getByRole("textbox", { name: /FC di riferimento/ });
  await hr.fill("185");
  await hr.blur();
  await expect.poll(() => storedReferences(page)).toEqual({ ftpWatts: 250, hrBpm: 185 });
  await page.reload();
  await page.getByText("Riferimenti e tempi", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: /FC di riferimento/ })).toHaveValue("185");
  await expect(page.getByRole("textbox", { name: /FTP/ })).toHaveValue("250");

  // Emptying every value resets: the record is deleted, the defaults are back.
  for (const name of [/FTP/, /FC di riferimento/]) {
    const field = page.getByRole("textbox", { name });
    await field.fill("");
    await field.blur();
  }
  await expect.poll(() => storedReferences(page)).toBeNull();
  expect(errors).toEqual([]);
});

test("a problem in the script is said in Italian, with the line and the spot (SNW-471)", async ({ page }) => {
  await page.goto("/training/new");
  await page.getByRole("textbox", { name: "Script" }).fill("10m Z1\n10m Z9");
  await expect(page.getByText("La zona deve essere da Z1 a Z7.")).toBeVisible();
  await expect(page.locator('[lang="en"]', { hasText: "Zone must be" })).toHaveCount(0);
});

test.describe("swipe a workout of the week (SNW-3102)", () => {
  test.use({ hasTouch: true });

  test("swiping a row duplicates it on the same day, with undo; a short swipe does nothing", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "the swipe is a touch gesture of the phone layout");
    const id = "00000000-0000-4000-8000-00000000b701";
    await importBackup(
      page,
      backupWith([], [{ collection: "planned_workouts", id, data: { id, day: dayAt(0), title: "Corsa da duplicare", sport: "running", script: "30m Z2\n", source: "local", sync: "local-only" } as Json, hlc: `${String(nowMs() - 120_000).padStart(15, "0")}:000000:e2e`, deleted: false }]),
    );
    await page.goto("/training");
    const rows = page.locator("li", { hasText: "Corsa da duplicare" });
    await expect(rows).toHaveCount(1);
    const row = rows.first();
    await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const drag = async (distances: readonly number[], release: boolean): Promise<void> => {
      const start = box.x + box.width * 0.5;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start, y }] });
      for (const dx of distances) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start - dx, y }] });
      if (release) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await drag([10, 20, 30, 40], true);
    await expect(rows).toHaveCount(1);
    await drag([20, 60, 110, 150], false);
    await expect(row.getByText("Duplica", { exact: true })).toBeVisible();
    await shot(page, "training-swipe-duplicate");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(rows).toHaveCount(2);
    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect(rows).toHaveCount(1);
  });
});
