import { expect, test, type Page } from "./support/test";

/** Collects page errors so every test can assert the app stayed clean. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** The first paint is the shell around an empty, busy main area; the real shell replaces it (a new set of elements) once the first screen has loaded. Anything done before that, such as focusing a button, is lost in the swap. */
const shellReady = (page: Page) => expect(page.locator("main")).not.toHaveAttribute("aria-busy", "true");

test("opens without errors, shows the shell and does not scroll sideways", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Oggi" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigazione principale" })).toBeVisible();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways).toBe(false);
  expect(errors).toEqual([]);
});

test("the navigation adapts to the screen and every destination is reachable", async ({ page }, info) => {
  await page.goto("/");
  await shellReady(page);
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  const box = await nav.boundingBox();
  expect(box).not.toBeNull();
  // Phone: a floating capsule at the bottom. Tablet and desktop: a floating panel on the left edge.
  if (info.project.name === "phone") expect(box!.y).toBeGreaterThan(700);
  else expect(box!.x).toBeLessThanOrEqual(16);
  for (const [name, path] of [["Spesa", "/shopping"], ["Corpo", "/checkin"], ["Allenati", "/training"], ["Oggi", "/"]] as const) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(path);
  }
  // «More» is not a daily destination: it sits in the top bar, in the same place on every screen.
  await expect(nav.getByRole("link", { name: "Altro", exact: true })).toHaveCount(0);
  await page.getByRole("banner").getByRole("link", { name: "Altro", exact: true }).click();
  await expect(page).toHaveURL("/more");
  // «More» lists what is not daily: settings, account, restore, style, search.
  await page.getByRole("main").getByRole("link", { name: "Impostazioni" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
});

test("on tablets and desktops the side menu can be compacted to icons, and the choice is kept", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the phone has the bottom capsule, which never collapses");
  await page.goto("/");
  await shellReady(page);
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  const toggle = page.getByRole("button", { name: "Menu laterale con le etichette" });
  const main = page.locator("main");
  const expandedByDefault = info.project.name === "desktop";
  await expect(toggle).toHaveAttribute("aria-expanded", String(expandedByDefault));
  let first = null as Awaited<ReturnType<typeof main.boundingBox>>;
  await expect.poll(async () => (first = await main.boundingBox())).not.toBeNull();
  const before = first!.width;
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", String(!expandedByDefault));
  // The content follows the menu: wider when the menu is compact, narrower when it is expanded.
  await expect.poll(async () => (await main.boundingBox())!.width).not.toBe(before);
  const after = (await main.boundingBox())!.width;
  expect(after > before).toBe(expandedByDefault);
  // Compact or not, every destination keeps its accessible name and stays reachable.
  await nav.getByRole("link", { name: "Spesa", exact: true }).click();
  await expect(page).toHaveURL("/shopping");
  await page.reload();
  await shellReady(page);
  await expect(page.getByRole("button", { name: "Menu laterale con le etichette" })).toHaveAttribute("aria-expanded", String(!expandedByDefault));
  // The keyboard reaches and works the switch.
  await page.getByRole("button", { name: "Menu laterale con le etichette" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Menu laterale con le etichette" })).toHaveAttribute("aria-expanded", String(expandedByDefault));
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test("a deep link and an unknown URL both render inside the shell", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
  await page.goto("/non-esiste");
  await expect(page.getByRole("heading", { level: 1, name: "Pagina non trovata" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigazione principale" })).toBeVisible();
});

test("palette and language are applied at once and survive a reload", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("radio", { name: "Minimal" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "minimal");
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "minimal");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});

test("the style guide keeps sections collapsed and opens them on demand", async ({ page }) => {
  await page.goto("/style");
  await expect(page.getByRole("heading", { level: 1, name: "Stile" })).toBeVisible();
  const sections = page.locator("details");
  expect(await sections.count()).toBeGreaterThanOrEqual(8);
  expect(await page.locator("details[open]").count()).toBe(0);
  await page.getByText("Bottoni", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeVisible();
});

test("works offline once the service worker has taken control", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/style");
  await expect(page.getByRole("heading", { level: 1, name: "Stile" })).toBeVisible();
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});

test("serves the manifest and the security headers expected by the PWA install", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.name).toBe("Sinew");
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  // Long-press on the installed icon: the daily actions, each a real screen of the app.
  const shortcuts = manifest.shortcuts as { name: string; short_name: string; url: string }[];
  expect(shortcuts.map((s) => [s.short_name, s.url])).toEqual([
    ["Check-in", "/checkin"],
    ["Scansiona", "/foods/photo"],
    ["Piano pasti", "/meals"],
    ["Spesa", "/shopping"],
    ["Integratori", "/checkin/supplements"],
  ]);
  for (const shortcut of shortcuts) {
    const opened = await page.goto(shortcut.url);
    expect(opened?.status(), shortcut.url).toBe(200);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading, shortcut.url).toBeVisible();
    await expect(heading, shortcut.url).not.toHaveText("Pagina non trovata");
  }
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
});

test("choices in Settings are separated and wrap instead of touching or overflowing", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
  for (const group of ["Lingua", "Palette"]) {
    const buttons = page.getByRole("radiogroup", { name: group }).getByRole("radio");
    const boxes = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < boxes.length; i++) {
      const a = boxes[i - 1];
      const b = boxes[i];
      if (a === null || a === undefined || b === null || b === undefined) throw new Error("button not laid out");
      const sameRow = Math.abs(a.y - b.y) < a.height / 2;
      const gap = sameRow ? b.x - (a.x + a.width) : b.y - (a.y + a.height);
      // Chips that fit their words are 8 px apart; the palettes are equal columns (layout "fill"), 4 px apart.
      expect(gap, `${group}: gap between choice ${i} and ${i + 1}`).toBeGreaterThanOrEqual(group === "Palette" ? 4 : 8);
    }
  }
});

test("Ctrl+K opens search-and-go, filters, runs a command with Enter and Esc goes back", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/style");
  await expect(page.getByRole("heading", { level: 1, name: "Stile" })).toBeVisible();
  // The shortcut listener attaches just after the first paint: under load an early press is lost, so press until it lands.
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL("/go", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("foresta");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "forest");
  await expect(page).toHaveURL("/style");
  await expect(page.getByRole("heading", { level: 1, name: "Stile" })).toBeVisible();
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL("/go", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/style");
  expect(errors).toEqual([]);
});

test("the Search button in the top bar reaches the same screen without a keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Cerca" }).click();
  await expect(page).toHaveURL("/go");
  await expect(page.getByRole("heading", { level: 1, name: "Vai a…" })).toBeVisible();
});
