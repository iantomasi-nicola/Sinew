import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ATHLETE, fakeIcu, KEY, remoteRun } from "./support/fake-icu";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The same session changed here and on intervals.icu (Q2 b), and sessions deleted there (Q3 b), in the real browser with a FAKE intervals.icu:
  synthetic sessions, nothing leaves the machine.
*/

const refresh = async (page: Page): Promise<void> => {
  await page.goto("/intervals");
  const answered = page.waitForResponse(/\/activities\?/);
  await page.getByRole("button", { name: "Aggiorna ora" }).click();
  await answered;
  await expect(page.getByRole("button", { name: "Aggiorna ora" })).toBeEnabled();
};

async function connect(page: Page): Promise<void> {
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
}

const PALETTES = process.env["E2E_SHOTS"] === undefined ? ["forest"] : ["forest", "minimal", "vivid"];

/** Clean by the numbers (axe, targets, sideways scroll), and one picture per palette when they are asked for. */
async function look(page: Page, name: string): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  for (const palette of PALETTES) {
    await page.evaluate((p) => document.documentElement.setAttribute("data-palette", p), palette);
    await shot(page, `${palette}-${name}`);
  }
}

async function edit(page: Page, name: string, values: Readonly<Record<string, string>>): Promise<void> {
  await page.goto("/intervals/activities");
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("link", { name: "Modifica", exact: true }).click();
  const sheet = page.getByRole("dialog");
  for (const [label, value] of Object.entries(values)) await sheet.getByLabel(new RegExp(`^${label}`)).fill(value);
  await sheet.getByRole("button", { name: /Salva/ }).click();
  await expect(page.getByText("da intervals.icu, modificata da te")).toBeVisible();
}

test("a session corrected here keeps the correction; changed there too, the person chooses; it survives a reload and works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  let there = [remoteRun(1), remoteRun(2), remoteRun(3)];
  const seen = await fakeIcu(page, 200, () => there);
  await connect(page);
  await edit(page, "Run 1", { "Durata": "48", "Distanza": "10" });
  await look(page, "session-edited");

  // Another field changes there: no conflict, both changes live together.
  there = [remoteRun(3), remoteRun(1, { name: "Tempo" }), remoteRun(2)];
  await refresh(page);
  await expect(page.getByRole("link", { name: "Conflitti" })).toHaveCount(0);
  await page.goto("/intervals/activities");
  await expect(page.getByRole("listitem").filter({ hasText: "Tempo" })).toContainText("10 km");
  await expect(page.getByRole("listitem").filter({ hasText: "Tempo" })).toContainText("modificata da te");
  await look(page, "activities-edited");

  // The same fields change there: a conflict, signalled in the hub, in the connection, in Settings and in the search.
  there = [remoteRun(1, { name: "Tempo", distance: 10400, moving_time: 3060 }), remoteRun(2), remoteRun(3)];
  await refresh(page);
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Conflitti" }) })).toContainText("1");
  await look(page, "icu-hub-conflict");
  await page.goto("/intervals/connect");
  await expect(page.getByRole("link", { name: "Conflitti" })).toBeVisible();
  await look(page, "icu-connect-conflict");
  await page.goto("/settings");
  await expect(page.getByText("1 da decidere")).toBeVisible();
  await page.goto("/go");
  await page.getByText("Conflitti con intervals.icu (1)").click();
  await expect(page).toHaveURL(/\/intervals\/conflicts$/);

  await page.getByText("Scegli dato per dato").click();
  await look(page, "conflicts");
  await context.setOffline(true);
  await page.getByRole("radiogroup", { name: "Durata" }).getByRole("radio", { name: /intervals\.icu/ }).check();
  await page.getByRole("button", { name: "Applica le scelte" }).click();
  await expect(page.getByText("Nessun conflitto")).toBeVisible();
  await look(page, "conflicts-none");
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("table", { name: "Tempo" })).toBeVisible();
  await page.getByRole("button", { name: "Tieni la mia" }).click();
  await expect(page.getByText("Nessun conflitto")).toBeVisible();
  await context.setOffline(false);

  await refresh(page);
  await expect(page.getByText("Tutto già aggiornato.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Conflitti" })).toHaveCount(0);
  expect(seen.every((s) => s.method === "GET")).toBe(true);
  // Going offline may catch the service worker still storing the app: the browser logs those downloads, and only those are left out.
  expect(errors.filter((e) => !e.includes("ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});

test("deleted there, removed here with a way back; an empty answer removes nothing; too many ask first", async ({ page }) => {
  // The browser itself logs the 404 of «is this session still there?»: that is the answer the check is looking for.
  const errors = watchErrors(page);
  const all = Array.from({ length: 24 }, (_, i) => remoteRun(i + 1));
  let there = all;
  await fakeIcu(page, 200, () => there);
  await connect(page);

  there = [];
  await refresh(page);
  await expect(page.getByText(/risposta vuota: non tolgo nulla/)).toBeVisible();
  await look(page, "icu-hub-empty-answer");

  there = all.slice(1);
  await refresh(page);
  await expect(page.getByText("Tolta 1 sessione che non è più su intervals.icu.")).toBeVisible();
  await look(page, "icu-hub-removed");
  await page.getByRole("link", { name: "Rimosse da intervals.icu" }).click();
  await expect(page.getByRole("button", { name: /^Ripristina: Run 1,/ })).toBeVisible();
  await look(page, "removed");
  await page.getByRole("button", { name: /^Ripristina: Run 1,/ }).click();
  await expect(page.getByText(/ora è tua, la trovi nel Registro/)).toBeVisible();
  await look(page, "removed-none");

  there = all.slice(13);
  await refresh(page);
  await page.getByRole("link", { name: "Sparite da intervals.icu" }).click();
  await look(page, "removed-confirm");
  await page.getByRole("button", { name: "Togli da Sinew (12)" }).click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await look(page, "removed-confirm-ask");
  await page.getByRole("button", { name: "Togli", exact: true }).click();
  await expect(page.getByText("Tolte 12 sessioni che non sono più su intervals.icu.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Ripristina: / })).toHaveCount(12);
  // The one brought back before is the person's: it was never among those to remove.
  await page.goto("/training/log");
  await expect(page.getByRole("listitem").filter({ hasText: "tua, non più su intervals.icu" })).toHaveCount(1);
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("the new screens do not jump while they load", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number; moved: string[] };
    w.shift = 0;
    w.moved = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node: Element | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] }[]) {
        if (entry.hadRecentInput) continue;
        w.shift += entry.value;
        for (const s of entry.sources) w.moved.push(`${s.node?.nodeName ?? "?"} «${(s.node?.textContent ?? "").slice(0, 30)}» y ${String(Math.round(s.previousRect.y))}→${String(Math.round(s.currentRect.y))}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  let there = Array.from({ length: 12 }, (_, i) => remoteRun(i + 1));
  await fakeIcu(page, 200, () => there);
  await connect(page);
  await edit(page, "Run 1", { "Distanza": "10" });
  there = [remoteRun(1, { distance: 10400 }), ...there.slice(2)];
  await refresh(page);
  await expect(page.getByText(/^Tolta 1 sessione/)).toBeVisible();
  for (const path of ["/intervals", "/intervals/connect", "/intervals/conflicts", "/intervals/removed", "/intervals/activities", "/settings", "/go"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
    await page.waitForTimeout(600);
    const { shift, moved } = await page.evaluate(() => {
      const w = window as unknown as { shift: number; moved: string[] };
      return { shift: w.shift, moved: w.moved.join("; ") };
    });
    expect(shift, `${path}: ${moved}`).toBeLessThan(0.01);
  }
});
