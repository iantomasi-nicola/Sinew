import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  The lifestyle screens under Body (journal, how you feel, soreness) on SYNTHETIC data, rich and empty, at 390 / 820 / 1440, with the measures of the
  other area audits. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5240 pnpm --filter @sinew/e2e test design-audit-lifestyle --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe700 + n).toString(16).padStart(12, "0")}`;

function richBackup(): Buffer {
  const notes = [
    "Gambe pesanti dopo le ripetute, scale difficili.",
    "Dormito poco, caffè in più. Allenamento di spinta saltato.",
    "Giornata leggera: camminata e mobilità.",
    "Prima uscita lunga della settimana, ritmo facile, nessun dolore.",
    "Spalla destra rigida al risveglio.",
  ];
  const tags = [["corsa", "recupero"], ["sonno"], ["recupero"], ["corsa"], ["spalla", "recupero"]];
  return kitchenBackup({
    extra: [
      ...notes.map((text, i) => record("journal_entries", uuid(i), { id: uuid(i), day: dayAt(-i), time: `${String(7 + i * 2).padStart(2, "0")}:30`, text, tags: tags[i] ?? [] })),
      ...Array.from({ length: 10 }, (_, i) =>
        record("soreness_days", uuid(20 + i), { id: uuid(20 + i), day: dayAt(-i), groups: i % 3 === 2 ? {} : { quadriceps: 1 + (i % 3), calves: i % 2 === 0 ? 1 : 2, ...(i === 1 ? { shoulders: 3 } : {}) } }),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        record("daily_wellness", uuid(40 + i), {
          id: uuid(40 + i),
          day: dayAt(-i - 1),
          mood: { value: 1 + ((i * 2) % 5), source: "user" },
          energy: { value: 1 + ((i * 3 + (i > 3 ? 1 : 0)) % 5), source: "user" },
          stress: { value: 1 + (i % 4), source: "user" },
          ...(i % 2 === 0 ? { sleepQuality: { value: 3 + (i % 3), source: "user" } } : {}),
        }),
      ),
    ],
  });
}

/** Old overall DOMS values still on the Check-in side (to show the move card) and sixty days of feelings for the recap. */
function recapBackup(): Buffer {
  return kitchenBackup({
    extra: [
      ...Array.from({ length: 60 }, (_, i) =>
        i % 4 === 3
          ? null
          : record("daily_wellness", uuid(100 + i), {
              id: uuid(100 + i),
              day: dayAt(-i),
              mood: { value: 1 + ((i * 2) % 5), source: "user" },
              stress: { value: 1 + (i % 4), source: "user" },
              ...(i % 3 === 0 ? { sleepQuality: { value: 2 + (i % 4), source: "user" } } : {}),
              ...(i < 3 ? { doms: { value: 3 + i, source: "user" } } : {}),
            }),
      ).flatMap((r) => (r === null ? [] : [r])),
      ...[0, 2, 5, 9, 14, 20].map((i) => record("journal_entries", uuid(200 + i), { id: uuid(200 + i), day: dayAt(-i), text: "Nota", tags: i % 2 === 0 ? ["corsa"] : ["recupero", "corsa"] })),
      ...[3, 4, 8, 12].map((i) => record("soreness_days", uuid(300 + i), { id: uuid(300 + i), day: dayAt(-i), groups: { quadriceps: 2, calves: 1 } })),
    ],
  });
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["recap-month", "/progress/recap"],
  ["recap-month-sleep", "/progress/recap?f=sleepQuality"],
  ["recap-year", `/progress/recap?y=${dayAt(0).slice(0, 4)}`],
  ["journal", "/progress/journal"],
  ["journal-filtered", "/progress/journal?tag=recupero"],
  ["journal-edit", "/progress/journal"],
  ["wellbeing", "/progress/wellbeing"],
  ["wellbeing-30", "/progress/wellbeing"],
  ["soreness", "/progress/soreness"],
  ["soreness-past", `/progress/soreness?day=${dayAt(-3)}`],
  ["reminders", "/meals/reminders"],
  ["workout-choice", "/workout"],
];

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, mode: string, name: string): Promise<void> {
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  const where = `${project} ${mode} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage: true });
}

async function visit(page: Page, mode: string): Promise<void> {
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    if (name === "journal-edit") {
      const edit = page.getByRole("button", { name: /^Modifica nota/ }).first();
      if ((await edit.count()) === 0) continue;
      await edit.click();
    }
    if (name === "wellbeing-30") await page.getByLabel("30 giorni").check({ force: true });
    await look(page, mode, name);
  }
}

test("lifestyle screens, rich data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  await visit(page, "rich");
  expect(problems).toEqual([]);
});

test("recap and the DOMS move card, in every palette", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, recapBackup());
  for (const palette of ["forest", "minimal", "vivid"]) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of [
      ["recap-month", "/progress/recap"],
      ["recap-year", `/progress/recap?y=${dayAt(0).slice(0, 4)}`],
      ["soreness-move", "/progress/soreness"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await look(page, palette, name);
    }
  }
  expect(problems).toEqual([]);
});

test("recap is navigable by address, says the same in text as in colour, and never goes past this month", async ({ page }) => {
  await importBackup(page, recapBackup());
  await page.goto("/progress/recap");
  const heat = page.getByRole("table", { name: /^Umore, .*: un valore per giorno$/ });
  await expect(heat).toBeVisible();
  // Every recorded day has its number as text, and a hatched (data-level=0) or future cell is not a number.
  const numbers = await heat.locator("td[data-level='1'], td[data-level='2'], td[data-level='3'], td[data-level='4'], td[data-level='5']").evaluateAll((cells) => cells.map((c) => (c.textContent ?? "").replace(/\s+/g, " ")));
  expect(numbers.length).toBeGreaterThan(0);
  for (const text of numbers) expect(text).toMatch(/: [1-5]$/);
  await expect(page.getByRole("button", { name: "Mese successivo" })).toBeDisabled();
  await page.getByRole("button", { name: "Mese precedente" }).click();
  await expect(page).toHaveURL(/[?&]m=\d{4}-\d{2}/);
  await page.getByRole("radio", { name: "Anno" }).click();
  await expect(page).toHaveURL(/[?&]y=\d{4}/);
  await expect(page.getByRole("table", { name: /un mese per riga$/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("table", { name: /un mese per riga$/ })).toBeVisible();
});

test("the feeling selector and the journal actions are laid out on one line and flush with the text", async ({ page }) => {
  await importBackup(page, richBackup());
  await page.goto("/progress/wellbeing");
  const group = page.getByRole("radiogroup", { name: /^Andamento/ });
  await expect(group).toBeVisible();
  const tall = await group.locator("label").evaluateAll((labels) => labels.filter((l) => l.getBoundingClientRect().height > 50).map((l) => l.textContent));
  expect(tall, "a segment of the selector wraps onto two lines").toEqual([]);
  await page.goto("/progress/journal");
  await expect(page.getByRole("button", { name: /^Modifica nota/ }).first()).toBeVisible();
  const gaps = await page.evaluate(() => {
    const out: string[] = [];
    const found = document.querySelectorAll('[class*="_entryActions_"]').length;
    if (found === 0) out.push("no journal entry actions found: the measure is vacuous");
    for (const item of Array.from(document.querySelectorAll('[class*="_entryActions_"]'))) {
      const first = item.querySelector("button");
      const text = item.parentElement?.querySelector('[class*="_entryText_"]');
      if (first === null || first === undefined || text === null || text === undefined) continue;
      const label = Array.from(first.childNodes).find((n) => n.nodeType === 3 || n.nodeType === 1) ?? first;
      const range = document.createRange();
      range.selectNodeContents(label);
      const dx = Math.abs(range.getBoundingClientRect().left - text.getBoundingClientRect().left);
      if (dx > 1) out.push(`the action label starts ${dx.toFixed(1)} px from the note text`);
    }
    return out;
  });
  expect(gaps).toEqual([]);
});

test("the link under a reminder note starts where the note starts", async ({ page }) => {
  await page.goto("/meals/reminders");
  const link = page.getByRole("link", { name: "Vai agli integratori" });
  await expect(link).toBeVisible();
  const dx = await link.evaluate((a) => {
    const range = document.createRange();
    range.selectNodeContents(a);
    const note = Array.from(document.querySelectorAll("p")).find((p) => p.textContent === "Non hai integratori attivi.");
    return note === undefined ? Number.NaN : Math.abs(range.getBoundingClientRect().left - note.getBoundingClientRect().left);
  });
  expect(dx).toBeLessThan(1);
});

test("lifestyle screens, empty data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await visit(page, "empty");
  expect(problems).toEqual([]);
});

test("a feeling and a soreness tap survive a reload", async ({ page }) => {
  await page.goto("/progress/wellbeing");
  const mood = page.getByRole("radiogroup", { name: "Umore" });
  await mood.locator("label", { hasText: "4" }).click();
  // The write is asynchronous: wait for its confirmation before leaving the page.
  await expect(page.getByText("Umore: 4 su 5.")).toBeVisible();
  await page.goto("/progress/soreness");
  await page.getByRole("button", { name: /^Glutei / }).click();
  await expect(page.getByText("Segnato: 1 gruppo")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Segnato: 1 gruppo")).toBeVisible();
  await page.goto("/progress/wellbeing");
  await expect(page.getByRole("radiogroup", { name: "Umore" }).getByLabel("4")).toBeChecked();
});
