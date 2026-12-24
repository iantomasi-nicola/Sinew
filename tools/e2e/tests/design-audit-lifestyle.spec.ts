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

const SCREENS: readonly (readonly [string, string])[] = [
  ["journal", "/progress/journal"],
  ["journal-filtered", "/progress/journal?tag=recupero"],
  ["journal-edit", "/progress/journal"],
  ["wellbeing", "/progress/wellbeing"],
  ["wellbeing-30", "/progress/wellbeing"],
  ["soreness", "/progress/soreness"],
  ["soreness-past", `/progress/soreness?day=${dayAt(-3)}`],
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
