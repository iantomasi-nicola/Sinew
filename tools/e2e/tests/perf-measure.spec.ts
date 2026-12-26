import { expect, test } from "./support/test";
import { foodName, perfBackup } from "./support/perf-backup";

/*
  Speed measurements on a big synthetic kitchen (5000 foods, 400 recipes, 600 stock rows, 56 meals), for docs/PERFORMANCE.md.
  It PRINTS the numbers (`PERF {...}` lines) and checks nothing about milliseconds: those depend on the machine. Off by default:

    E2E_PERF=1 E2E_CPU=4 E2E_PORT=6040 pnpm --filter @sinew/e2e test perf-measure --trace off --project=phone --workers=1
*/
test.skip(process.env["E2E_PERF"] !== "1", "measurement only: set E2E_PERF=1");
test.setTimeout(240_000);

/** The restore flow of page-checks, with room for a big file on a slowed CPU. */
async function importBig(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: perfBackup() });
  await expect(page.getByText("Record nel file")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible({ timeout: 120_000 });
}

const SCREENS: readonly (readonly [string, string, string])[] = [
  ["today", "/", "main"],
  ["foods", "/foods", 'a[href^="/foods/0"]'],
  ["recipes", "/recipes", 'a[href^="/recipes/0"]'],
  ["pantry", "/pantry", 'a[href^="/pantry/0"]'],
  ["shopping", "/shopping", "main"],
  ["plan", "/meals", "main"],
];

test("big kitchen: opening the screens", async ({ page }) => {
  await importBig(page);
  const session = await page.context().newCDPSession(page);
  await session.send("Performance.enable");
  for (const [name, url, selector] of SCREENS) {
    await page.addInitScript(`(() => { window.__t = { tasks: 0, longest: 0, hit: -1 }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__t.tasks += e.duration; window.__t.longest = Math.max(window.__t.longest, e.duration); } }).observe({ type: "longtask", buffered: true }); const sel = ${JSON.stringify(selector)}; const check = () => { if (window.__t.hit < 0 && document.querySelector(sel)) window.__t.hit = performance.now(); }; new MutationObserver(check).observe(document, { childList: true, subtree: true }); })()`);
    await page.goto(url);
    await expect(page.locator(selector).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    const t = await page.evaluate(() => (window as unknown as { __t: { tasks: number; longest: number; hit: number } }).__t);
    const m = Object.fromEntries((await session.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    console.log(`PERF ${JSON.stringify({ screen: name, firstUsefulMs: Math.round(t.hit), longTaskTotalMs: Math.round(t.tasks), longTaskMaxMs: Math.round(t.longest), domNodes: m["Nodes"], heapMB: Math.round(((m["JSHeapUsedSize"] as number) / 1048576) * 10) / 10 })}`);
  }
});

test("big kitchen: searching foods while typing", async ({ page }) => {
  await importBig(page);
  await page.goto("/foods");
  await expect(page.locator('a[href^="/foods/0"]').first()).toBeVisible({ timeout: 60_000 });
  const box = page.getByRole("searchbox").or(page.locator('input[name="q"]')).first();
  await page.evaluate(`(() => { window.__e = { worst: 0, total: 0, n: 0 }; new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__e.worst = Math.max(window.__e.worst, e.duration); window.__e.total += e.duration; window.__e.n++; } }).observe({ type: "event", durationThreshold: 16, buffered: false }); })()`);
  await box.click();
  const rowsBefore = await page.locator('a[href^="/foods/0"]').count();
  const expected = Array.from({ length: 5000 }, (_, n) => foodName(n).toLowerCase()).filter((name) => name.includes("pasta") && name.includes("integrale")).length;
  const start = Date.now();
  await page.keyboard.type("pasta integrale", { delay: 60 });
  const typed = Date.now() - start;
  const lastKey = Date.now();
  await expect(page.getByRole("status").filter({ hasText: `${String(expected)} alimenti` })).toBeVisible({ timeout: 60_000 });
  const settledMs = Date.now() - lastKey;
  await page.waitForTimeout(500);
  const e = await page.evaluate(() => (window as unknown as { __e: { worst: number; total: number; n: number } }).__e);
  const rowsAfter = await page.locator('a[href^="/foods/0"]').count();
  console.log(`PERF ${JSON.stringify({ screen: "foods-search", expected, typingExtraMs: typed - 15 * 60, resultsAfterLastKeyMs: settledMs, worstEventMs: Math.round(e.worst), slowEvents: e.n, rowsBefore, rowsAfter })}`);
});
  const typed = Date.now() - start;
  await page.waitForTimeout(1000);
  const e = await page.evaluate(() => (window as unknown as { __e: { worst: number; total: number; n: number } }).__e);
  const rowsAfter = await page.locator('a[href^="/foods/0"]').count();
  console.log(`PERF ${JSON.stringify({ screen: "foods-search", typingExtraMs: typed - 15 * 60, worstEventMs: Math.round(e.worst), slowEvents: e.n, rowsBefore, rowsAfter })}`);
});
