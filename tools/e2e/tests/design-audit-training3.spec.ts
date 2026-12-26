import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ATHLETE, KEY } from "./support/fake-icu";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  V1.8 «Allenamento avanzato» on SYNTHETIC data, with intervals.icu answered by the test: the route drawing (no map service,
  no tile request) and the similar-sessions comparison, at 390 / 820 / 1440. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5391 pnpm --filter @sinew/e2e test design-audit-training3 --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xc800 + n).toString(16).padStart(12, "0")}`;
const RUN = uuid(1);
const LONELY = uuid(9);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET,POST,PUT" };

function backup(): Buffer {
  const activity = (n: number, offset: number, sport: string, meters: number | undefined, seconds: number, hr: number | undefined, externalId: string) =>
    record("activities", uuid(n), { id: uuid(n), source: "intervals", sport, day: dayAt(offset), startMinute: 7 * 60, durationSeconds: seconds, ...(meters === undefined ? {} : { distanceMeters: meters }), ...(hr === undefined ? {} : { avgHeartRate: hr }), externalId });
  return kitchenBackup({
    extra: [
      activity(1, -1, "running", 10_000, 3000, 148, "i1001"),
      activity(2, -8, "running", 10_400, 3180, 152, "i1002"),
      activity(3, -15, "running", 9_700, 3100, 155, "i1003"),
      activity(4, -22, "running", 10_100, 3050, undefined, "i1004"),
      activity(5, -29, "running", 8_800, 2900, 150, "i1005"),
      activity(6, -3, "cycling", 40_000, 4800, 138, "i1006"),
      activity(9, -40, "swimming", 1500, 2100, undefined, "i1009"),
      // Entered by hand, and two sessions on the same day as i1002: the comparison covers every source, and the chart combines the day.
      record("activities", uuid(10), { id: uuid(10), source: "manual", sport: "running", day: dayAt(-60), startMinute: 18 * 60, durationSeconds: 3200, distanceMeters: 10_200 }),
      record("activities", uuid(11), { id: uuid(11), source: "manual", sport: "running", day: dayAt(-8), startMinute: 19 * 60, durationSeconds: 3000, distanceMeters: 10_000 }),
    ],
  });
}

async function fakes(page: Page): Promise<{ readonly hosts: Set<string> }> {
  const hosts = new Set<string>();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) hosts.add(u.hostname);
  });
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (url.pathname.endsWith("/streams.json")) {
      const time = Array.from({ length: 3001 }, (_, i) => i);
      return json([
        { type: "time", data: time },
        { type: "distance", data: time.map((t) => t * 3.33) },
        { type: "heartrate", data: time.map((t) => 130 + Math.round(20 * Math.sin(t / 300))) },
        { type: "velocity_smooth", data: time.map((t) => 3.3 + 0.4 * Math.sin(t / 200)) },
        { type: "latlng", data: time.map((t) => 45.4642 + 0.004 * Math.sin(t / 480) + t * 2e-6), data2: time.map((t) => 9.19 + 0.006 * Math.sin(t / 240 + 1) * Math.cos(t / 700)) },
      ]);
    }
    return json([]);
  });
  return { hosts };
}

async function connect(page: Page): Promise<void> {
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  // Saving leads straight to the Intervals home, so the saved key is only on screen for a moment: wait for the arrival, then check the key is kept.
  await expect(page).toHaveURL(/\/intervals$/);
  await page.goto("/intervals/connect");
  await expect(page.getByText("Chiave salvata")).toBeVisible();
}

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400);
  const project = test.info().project.name;
  const where = `${project} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${name}.png`, fullPage: true });
}

test("route drawing and similar sessions", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const seen = await fakes(page);
  await importBackup(page, backup());
  await connect(page);

  await page.goto(`/intervals/activities/${RUN}`);
  await expect(page.getByRole("img", { name: /Percorso della sessione/ })).toBeVisible();
  await look(page, "detail-route");

  await page.getByRole("link", { name: "Confronta con sessioni analoghe" }).click();
  await expect(page).toHaveURL(new RegExp(`/intervals/activities/${RUN}/similar$`));
  await expect(page.getByText(/distanza entro ±10%/)).toBeVisible();
  // The 8 800 m run is outside ±10% of 10 000 m; the bike and the swim are other sports; the two runs entered by hand count (older history and a second session on the same day).
  await expect(page.getByRole("list", { name: "Sessioni a confronto" }).getByRole("listitem")).toHaveCount(6);
  await expect(page.getByText(/da qualunque fonte/)).toBeVisible();
  await look(page, "similar");

  await page.goto(`/intervals/activities/${LONELY}/similar`);
  await expect(page.getByText("Nessuna sessione analoga")).toBeVisible();
  await look(page, "similar-empty");

  // Privacy: only intervals.icu was asked; no map, no tile.
  expect([...seen.hosts].filter((h) => h !== "intervals.icu")).toEqual([]);
  expect(problems).toEqual([]);
});
