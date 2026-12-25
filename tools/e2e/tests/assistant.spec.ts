import type { Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { addKey, installFakeAi, KEY } from "./support/fake-capture";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";

/*
  The assistant (/assistant) with an invented key and an AI answered by Playwright: what is sent is what the preview shows, once per consent,
  and the host of the service is closed while there is no key. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5410 pnpm --filter @sinew/e2e test assistant --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const HOST = "https://generativelanguage.googleapis.com";
const NOTE = "gambe pesanti dopo le ripetute";
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0x430000 + n).toString(16).padStart(12, "0")}`;
const user = (value: number) => ({ value, source: "user" });
const days = (count: number, make: (ago: number) => readonly Json[]): Json[] => Array.from({ length: count }, (_, i) => make(i)).flat();

const backup = (): Buffer =>
  kitchenBackup({
    extra: [
      ...days(40, (i) => (i % 5 === 3 ? [] : [record("weigh_ins", uuid(i), { id: uuid(i), day: dayAt(-i), weightKg: Math.round((71.2 + i * 0.03) * 10) / 10, source: "scale", bodyFatPercent: 14.2 })])),
      ...days(40, (i) => [record("meal_log", uuid(1000 + i), { id: uuid(1000 + i), day: dayAt(-i), slot: "lunch", ref: { kind: "food", foodId: ids.pasta, quantity: { amount: 2300 + ((i * 131) % 600), unit: "g" } } })]),
      ...days(40, (i) => (i % 3 === 0 ? [record("activities", uuid(2000 + i), { id: uuid(2000 + i), source: "manual", sport: i % 6 === 0 ? "running" : "cycling", day: dayAt(-i), startMinute: 420, durationSeconds: 3000, distanceMeters: 9000 })] : [])),
      ...days(40, (i) => [record("daily_wellness", uuid(3000 + i), { id: uuid(3000 + i), day: dayAt(-i), sleepMinutes: user(390 + ((i * 37) % 100)), mood: user(2 + ((i * 3) % 4)), energy: user(3) })]),
      record("journal_entries", uuid(4000), { id: uuid(4000), day: dayAt(-2), text: NOTE, tags: [] }),
    ],
  });

/** An answer that names the figures of THIS preview, as a careful model would. */
function answerTo(exact: string) {
  const ref = (label: string): string => {
    const found = exact.split("\n").find((line) => line.includes(` | ${label} | `));
    if (found === undefined) throw new Error(`no «${label}» in the preview`);
    return found.slice(0, found.indexOf(" ="));
  };
  return {
    kind: "answer",
    paragraphs: [
      `Hai mangiato in media ${ref("Energia mangiata, media")} al giorno, con proteine a ${ref("Proteine, media")}. Rispetto al periodo prima l'energia è cambiata di ${ref("Energia mangiata, differenza dal periodo prima")}.`,
      `Il peso medio è ${ref("Peso, media")}. Un periodo così corto dice poco sulla direzione: guarda l'andamento più lungo.`,
    ],
    proposals: [{ screen: "checkin", text: "Continua a segnare il sonno ogni mattina: con più giorni il confronto diventa più solido." }, { screen: "insights", text: "Guarda gli stessi numeri nel grafico." }],
  };
}

async function audit(page: Page, name: string): Promise<void> {
  // The screen itself, not the empty frame before it: an audit of nothing always passes.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${name}-${project}.png`, fullPage: !name.includes("review") });
  const problems = [
    ...((await noSidewaysScroll(page)) ? [] : ["scrolls sideways"]),
    ...(await axeViolations(page)),
    ...(await smallTargets(page)),
    ...(await layoutProblems(page, { noNesting: true })),
    ...(await rhythmProblems(page)),
    ...(await unevenRows(page)),
  ];
  expect.soft(problems, `${project} ${name}`).toEqual([]);
}

/** Whether the page itself can reach the service (a policy refuses the request before it leaves). */
const reaches = (page: Page) => page.evaluate((url) => fetch(`${url}/v1beta/models`).then(() => true, () => false), HOST);

test("asks with an exact preview, sends it once, shows the figures of the app and keeps the answer on the device", async ({ page, context }) => {
  test.setTimeout(180_000);
  const answer = {};
  const ai = await installFakeAi(context, answer);
  await importBackup(page, backup());
  await addKey(page);
  await page.goto("/more");
  await page.getByRole("link", { name: /^Assistente/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Assistente" })).toBeVisible();
  await audit(page, "ask-empty");

  for (const name of ["Nutrizione", "Allenamento", "Corpo", "Benessere"]) await page.getByRole("button", { name, exact: true }).click();
  await audit(page, "ask-week");
  await page.getByRole("button", { name: "Vedi cosa parte" }).click();
  const exact = (await page.getByTestId("exact-text").textContent()) ?? "";
  expect(exact).toContain("{{N1}} = ");
  expect(exact).not.toContain(NOTE);
  await audit(page, "review");
  // The address holds the sheet: Back closes it, and nothing has been sent.
  await page.goBack();
  await expect(page.getByTestId("exact-text")).toHaveCount(0);
  expect(ai.bodies).toEqual([]);

  await page.getByRole("switch", { name: "Anche le note del Diario" }).click();
  await page.getByRole("button", { name: "Vedi cosa parte" }).click();
  await expect(page.getByTestId("exact-text")).toContainText(NOTE);
  const withNotes = await page.getByTestId("exact-text").textContent();
  Object.assign(answer, answerTo(withNotes ?? ""));
  await page.getByRole("button", { name: "Acconsento e invia" }).click();
  const region = page.getByRole("region", { name: "Risposta" });
  await expect(region).toContainText("Hai mangiato in media");
  await expect(region).toContainText("kcal");
  expect(await region.textContent()).not.toContain("{{");
  expect(ai.bodies).toHaveLength(1);
  const sent = JSON.parse(ai.bodies[0] ?? "") as { contents: { parts: { text?: string }[] }[] };
  expect(sent.contents.flatMap((c) => c.parts).map((p) => p.text)).toEqual([withNotes]);
  expect(ai.bodies[0]).not.toContain(KEY);
  await audit(page, "answer");

  // Still there after a reload, offline too.
  await page.reload();
  await expect(region).toBeVisible();
  await page.getByRole("link", { name: "Assistente" }).first().click();
  await expect(page.getByRole("list", { name: "Domande fatte" }).getByRole("listitem")).toHaveCount(1);
  await audit(page, "history");
  await page.goto("/assistant?ask=month");
  await audit(page, "ask-month");
  await page.goto("/assistant?ask=free");
  await page.getByLabel("La tua domanda").fill("Dormo meno quando corro di più?");
  await audit(page, "ask-free");
  await page.goto("/assistant?ask=screen");
  await audit(page, "ask-screen");
});

test("the host of the AI is closed without a key, open with one, closed again once it is deleted", async ({ page, context }) => {
  await installFakeAi(context);
  await page.goto("/settings");
  await expect(page.locator("meta[data-ai-hosts]")).toHaveCount(1);
  expect(await reaches(page)).toBe(false);
  await addKey(page);
  expect(await reaches(page)).toBe(true);
  await page.getByRole("button", { name: "Elimina", exact: true }).first().click();
  await expect(page.getByText("Chiave eliminata da questo dispositivo.")).toBeVisible();
  expect(await reaches(page)).toBe(false);
});

test("an answer with a number of its own is put aside with the reason", async ({ page, context }) => {
  await installFakeAi(context, { kind: "answer", paragraphs: ["Hai dormito 5 ore."] });
  await importBackup(page, backup());
  await addKey(page);
  await page.goto("/assistant?ask=screen&screen=recap");
  await page.getByRole("button", { name: "Vedi cosa parte" }).click();
  await page.getByRole("button", { name: "Acconsento e invia" }).click();
  await expect(page.getByText("Conteneva un numero che non viene dai tuoi dati.")).toBeVisible();
  await expect(page.getByText("Hai dormito 5 ore.")).toBeHidden();
  await audit(page, "refused");
});

test("in every palette and in English", async ({ page, context }) => {
  test.setTimeout(180_000);
  test.skip(test.info().project.name !== "phone", "the palette does not depend on the width");
  await installFakeAi(context, { kind: "medical" });
  await importBackup(page, backup());
  for (const palette of ["vivid", "minimal", "forest"]) {
    await page.evaluate((id) => localStorage.setItem("sinew.palette", id), palette);
    await page.goto("/assistant?ask=week");
    await audit(page, `palette-${palette}`);
  }
  await page.evaluate(() => localStorage.setItem("sinew.locale", "en"));
  await page.goto("/assistant?ask=screen&screen=energy");
  await audit(page, "en");
  await page.getByRole("button", { name: "See what is sent" }).click();
  await expect(page.getByRole("link", { name: "Add an AI key" })).toBeVisible();
  await audit(page, "en-review-nokey");
});

test("the four kinds of question never leave one alone on a row", async ({ page }) => {
  await page.goto("/assistant");
  const group = page.getByRole("radiogroup", { name: "Cosa vuoi sapere" });
  await expect(group).toBeVisible();
  const rows = (await group.locator("label").all()).map(async (l) => Math.round((await l.boundingBox())?.y ?? -1));
  const ys = await Promise.all(rows);
  const perRow = ys.reduce<Record<number, number>>((n, y) => ({ ...n, [y]: (n[y] ?? 0) + 1 }), {});
  // Four in one row (tablet, desktop) or two rows of two (phone): never three and one.
  const counts = Object.values(perRow);
  expect(counts.length === 1 || (counts.length === 2 && counts.every((c) => c === 2)), `per row: ${counts.join("+")}`).toBe(true);
});
