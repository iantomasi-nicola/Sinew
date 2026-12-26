import { createHash } from "node:crypto";
import { nowMs, today } from "./support/clock";
import { BACKUP_FORMAT, BACKUP_VERSION, canonicalJson, type Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Workout Live in the real browser. Time is Playwright's page clock: after `pauseAt` it moves ONLY when the test says so
  (`runFor`), so every figure below is computed by hand from the script and the instants of the taps, not read back from the app.
*/

const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const STEP = 60_000;

/** The calendar day of a clock time in the machine's own zone, which is also the browser's. */
function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A backup file holding one planned workout for today (the way a person would bring it in; the checksum is the one the data layer verifies). */
function plannedBackup(day: string, title: string, script: string, sport = "Run"): Buffer {
  const records: Json[] = [
    {
      collection: "planned_workouts",
      id: "00000000-0000-4000-8000-0000000000a1",
      data: { id: "00000000-0000-4000-8000-0000000000a1", day, title, sport, script, source: "local", sync: "local-only" },
      hlc: `${String(nowMs() - 60_000).padStart(15, "0")}:000000:e2e`,
      deleted: false,
    },
  ];
  const checksum = `sha256:${createHash("sha256").update(canonicalJson(records)).digest("hex")}`;
  return Buffer.from(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: nowMs(), checksum, records }));
}

interface Clock {
  readonly start: number;
  /** Moves the page clock forward and fires everything that falls due, in order. */
  readonly run: (ms: number) => Promise<void>;
}

/**
 * The app boots after the launch screen has painted (a requestAnimationFrame, then a setTimeout 0, in index.html): both are the
 * page clock's, so on a stopped clock a page that was just loaded stays on the launch screen for ever. The clock is moved a little
 * until the app has replaced it; the time this uses is far below the tests' own steps, which are measured from their own clicks.
 */
async function appBooted(page: Page): Promise<void> {
  await expect.poll(async () => { await page.clock.runFor(50); return page.locator(".launch").count(); }, { message: "the app replaces the launch screen" }).toBe(0);
}

/** Navigates on the stopped clock and waits for the app to be on screen. */
async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await appBooted(page);
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await appBooted(page);
}

/** Opens `path` on a page clock that stops, so that only `run` moves time. */
async function openOnClock(page: Page, path: string, before?: () => Promise<void>): Promise<Clock> {
  // Noon of today, not the real time: the clock runs ten minutes before it is paused, and a run that starts just before midnight would otherwise cross into the next day, away from the day of the plan it imported.
  const noon = today();
  noon.setHours(12, 0, 0, 0);
  const start = noon.getTime();
  await page.clock.install({ time: start });
  if (before !== undefined) await before();
  await page.goto(path);
  // The clock still runs here: the app boots by itself; it is stopped once it is on screen.
  await expect(page.locator(".launch")).toHaveCount(0);
  const paused = start + 10 * STEP;
  await page.clock.pauseAt(paused);
  return { start: paused, run: (ms) => page.clock.runFor(ms) };
}

const hero = (page: Page) => page.getByText("Rimanente", { exact: true }).locator("xpath=ancestor::dl[1]").locator("dd");
const phaseTitle = (page: Page) => page.getByRole("heading", { level: 2 });
const metricOf = (page: Page, label: string) => page.locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");

async function chooseScript(page: Page, script: string): Promise<void> {
  await page.getByRole("radio", { name: "Script", exact: true }).check();
  await page.getByLabel("Script dell'allenamento").fill(script);
}

async function begin(page: Page, script: string): Promise<void> {
  await visit(page, "/workout");
  await chooseScript(page, script);
  await page.getByRole("button", { name: "Avvia", exact: true }).click();
  await expect(page).toHaveURL("/workout/live");
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
}

/** The finished sessions in the log of this device, read from IndexedDB like the data layer wrote them. */
interface StoredSession {
  readonly id: string;
  readonly sport?: string;
  readonly activeSeconds: number;
  readonly restSeconds: number;
  readonly closeReason: string;
  readonly counts: Record<string, number>;
  readonly sets: { readonly outcome: string; readonly result?: Record<string, number> }[];
}

async function storedSessions(page: Page): Promise<StoredSession[]> {
  return page.evaluate(
    () =>
      new Promise<StoredSession[]>((resolve, reject) => {
        const open = indexedDB.open("sinew");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("records").objectStore("records").getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            const rows = (all.result as { collection: string; deleted: boolean; data: StoredSession }[]).filter((r) => r.collection === "workout_sessions" && !r.deleted);
            open.result.close();
            resolve(rows.map((r) => r.data));
          };
        };
      }),
  );
}

/** axe waits on timers, so the page clock has to run while it works; it is stopped again right after. */
async function axeOnRunningClock(page: Page): Promise<string[]> {
  await page.clock.resume();
  const violations = await axeViolations(page);
  // eslint-disable-next-line no-restricted-syntax -- runs in the page, whose clock is the one being paused
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1000);
  return violations;
}

async function expectClean(page: Page, label: string, options: { readonly axe?: boolean } = {}): Promise<void> {
  expect(await smallTargets(page), `${label}: touch targets`).toEqual([]);
  expect(await noSidewaysScroll(page), `${label}: sideways scroll`).toBe(true);
  if (options.axe !== false) expect(await axeOnRunningClock(page), `${label}: axe`).toEqual([]);
}

test("a strength session from script to the log, with pause, rests and an early end, and it is still there after a reload", async ({ page }, info) => {
  const errors = watchErrors(page);
  const clock = await openOnClock(page, "/workout");
  await begin(page, "3x8 Pull-up +10kg rir 2 rest 90s");
  await shot(page, "live-set");

  // Set 1: the plan is in the fields; 7 reps at 12.5 kg, confirmed 20 s after the start.
  await expect(page.getByText("Serie 1 di 3", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Ripetizioni")).toHaveValue("8");
  await expect(page.getByLabel("Carico (kg)")).toHaveValue("10");
  await page.getByLabel("Ripetizioni").fill("7");
  await page.getByRole("button", { name: "2,5 kg in più" }).click();
  await expect(page.getByLabel("Carico (kg)")).toHaveValue("12,5");
  await clock.run(20_000);
  await page.getByRole("button", { name: "Fatto", exact: true }).click();

  // Rest of 90 s from T+20 s: 1:30 now, 1:00 ten seconds... thirty seconds later.
  await expect(phaseTitle(page)).toHaveText("Recupero");
  await expect(hero(page)).toHaveText("1:30");
  await clock.run(30_000);
  await expect(hero(page)).toHaveText("1:00");
  await shot(page, "live-rest");

  // A pause freezes it: ten minutes of pause change nothing, and do not count.
  await page.getByRole("button", { name: "Pausa", exact: true }).click();
  await expect(page.getByText("In pausa", { exact: true })).toBeVisible();
  await shot(page, "live-paused");
  await clock.run(10 * STEP);
  await expect(hero(page)).toHaveText("1:00");
  await page.getByRole("button", { name: "Riprendi", exact: true }).click();

  // The rest runs out by itself 60 s after the resume (T+110 s of training): set 2, with the 12.5 kg of set 1.
  await clock.run(61_000);
  await expect(page.getByText("Serie 2 di 3", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Carico (kg)")).toHaveValue("12,5");
  await clock.run(29_000);
  await page.getByRole("button", { name: "Fatto", exact: true }).click();

  // Rest 90 s, set 3 begins at T+230 s; ended at T+260 s.
  await clock.run(91_000);
  await expect(page.getByText("Serie 3 di 3", { exact: true })).toBeVisible();
  await clock.run(29_000);
  await page.getByRole("button", { name: "Termina", exact: true }).click();
  await expect(page.getByText("Terminare l'allenamento?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continua", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Sì, termina" }).click();

  // 4:20 of training (the pause is not training), 3:00 of rest, 2 sets done and one half done; 10 minutes paused.
  await expect(page.getByRole("heading", { level: 1, name: "Riepilogo" })).toBeVisible();
  await expect(metricOf(page, "Durata")).toContainText("4:20");
  await expect(metricOf(page, "Recuperi")).toHaveText("3:00");
  await expect(metricOf(page, "In pausa")).toHaveText("10:00");
  await expect(page.getByText("2 fatte · 1 a metà")).toBeVisible();
  await shot(page, "summary");
  await expectClean(page, "summary");
  expect(await storedSessions(page)).toEqual([]);

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  const [saved, ...others] = await storedSessions(page);
  expect(others).toEqual([]);
  expect(saved).not.toHaveProperty("sport"); // a script written by hand has no sport: its energy is not guessed
  expect(saved).toMatchObject({ activeSeconds: 260, restSeconds: 180, closeReason: "stopped-early", counts: { done: 2, skipped: 0, partial: 1, notDone: 0 } });
  expect(saved?.sets[0]?.result).toMatchObject({ reps: 7, loadKg: 12.5 });
  expect(saved?.sets[1]?.result).toMatchObject({ reps: 8, loadKg: 12.5 });

  // After a reload the session is in the log, and the screen says so without asking to resume anything.
  await reload(page);
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  expect(await storedSessions(page)).toHaveLength(1);
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page).toHaveURL("/workout");
  await expect(page.getByRole("heading", { level: 1, name: "Sessione" })).toBeVisible();
  expect(await storedSessions(page)).toHaveLength(1);
  expect(errors).toEqual([]);
  void info;
});

test("timed blocks run by themselves: an interval, EMOM minutes, an AMRAP with rounds, then a distance interval ended by the athlete", async ({ page }) => {
  const errors = watchErrors(page);
  const clock = await openOnClock(page, "/workout");
  await begin(page, "10s Z1\nemom 2m (1x10 Push-up)\namrap 1m (1x5 Pull-up)\n400mtr Z4");

  await expect(hero(page)).toHaveText("0:10");
  await clock.run(4_000);
  await expect(hero(page)).toHaveText("0:06");
  await clock.run(6_000);

  // EMOM, minute 1: confirm it; the rest of the minute is rest, and the next minute starts by itself at T+70 s.
  await expect(page.getByText("Minuto 1 di 2", { exact: true })).toBeVisible();
  await expect(hero(page)).toHaveText("1:00");
  await page.getByRole("button", { name: "Fatto", exact: true }).click();
  await expect(page.getByText("Fatto: il resto del minuto è recupero.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Fatto", exact: true })).toHaveCount(0);
  await clock.run(60_000);
  await expect(page.getByText("Minuto 2 di 2", { exact: true })).toBeVisible();
  await clock.run(60_000);

  // AMRAP of 1 minute: two rounds counted.
  await expect(phaseTitle(page)).toHaveText("AMRAP");
  await page.getByRole("button", { name: "+1 giro" }).click();
  await page.getByRole("button", { name: "+1 giro" }).click();
  await expect(metricOf(page, "Giri")).toHaveText("2");
  await shot(page, "live-amrap");
  await clock.run(60_000);

  // The distance interval has no clock: the athlete ends it, here at once (T+190 s).
  await expect(page.getByText("400 m")).toBeVisible();
  await page.getByRole("button", { name: "Fatto", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Riepilogo" })).toBeVisible();
  await expect(page.getByText("Allenamento completato: controlla e salva.")).toBeVisible();
  await expect(metricOf(page, "Durata")).toContainText("3:10");
  // Five work phases: the interval, two EMOM minutes (the second ran out unconfirmed), the AMRAP and the distance interval.
  await expect(page.getByText("5 fatte")).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  const [saved] = await storedSessions(page);
  expect(saved).toMatchObject({ activeSeconds: 190, closeReason: "completed", counts: { done: 5 } });
  expect(saved?.sets.find((s) => s.result?.["rounds"] !== undefined)?.result?.["rounds"]).toBe(2);
  expect(errors).toEqual([]);
});

test("a planned workout of today is already chosen, and «undo the last» takes a confirmed set back", async ({ page }) => {
  const errors = watchErrors(page);
  const day = dayOf(nowMs());
  const clock = await openOnClock(page, "/workout", () => importBackup(page, plannedBackup(day, "Corsa lunga", "# Corsa lunga\n20m Z2\n10m Z3")));
  await expect(page.getByRole("button", { name: "Scelto", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anteprima" })).toBeVisible();
  await page.getByRole("button", { name: "Avvia", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Corsa lunga" })).toBeVisible();
  await expect(hero(page)).toHaveText("20:00");
  await clock.run(30_000);
  await page.getByRole("button", { name: "Salta", exact: true }).click();
  await expect(hero(page)).toHaveText("10:00");
  await page.getByRole("button", { name: "Annulla l'ultima" }).click();
  // The skip never happened: the first interval is current again, 30 s into its 20 minutes.
  await expect(hero(page)).toHaveText("19:30");
  expect(errors).toEqual([]);
});

test("a session started from a planned workout keeps its sport, and one written by hand has none (SNW-1090)", async ({ page }) => {
  const errors = watchErrors(page);
  const day = dayOf(Date.now());
  const clock = await openOnClock(page, "/workout", () => importBackup(page, plannedBackup(day, "Forza A", "# Forza A\n3x8 squat 60kg", "strength")));
  await page.getByRole("button", { name: "Avvia", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await clock.run(30_000);
  await page.getByRole("button", { name: "Termina", exact: true }).click();
  await page.getByRole("button", { name: "Sì, termina" }).click();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  const [saved, ...others] = await storedSessions(page);
  expect(others).toEqual([]);
  expect(saved?.sport).toBe("strength");
  expect(errors).toEqual([]);
});

test("found again after a reload: it asks, resumes by the clock, and the time away is not training; it works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  const clock = await openOnClock(page, "/workout");
  await begin(page, "10m Z1\n5m Z2");
  await clock.run(60_000);
  await expect(hero(page)).toHaveText("9:00");

  // Offline from here on: the page, the session and the clock do not need the network.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await reload(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await visit(page, "/workout/live");
  await expect(page.getByRole("heading", { level: 1, name: "Riprendere l'allenamento?" })).toBeVisible();
  await shot(page, "resume");
  await expectClean(page, "resume", { axe: false });

  // Ten minutes pass with the screen off. Resuming goes on by the clock: 1 + 10 minutes in, the second interval has 4:00 left.
  await clock.run(10 * STEP);
  await page.getByRole("button", { name: "Riprendi", exact: true }).click();
  await expect(phaseTitle(page)).toHaveText("Intervallo");
  await expect(hero(page)).toHaveText("4:00");
  await page.getByRole("button", { name: "Pausa", exact: true }).click();
  await expect(page.getByText("In pausa", { exact: true })).toBeVisible();
  await context.setOffline(false);

  // Reload again while paused: it asks again, and «finish and save» ends where the app was last seen alive, not now.
  await reload(page);
  await expect(page.getByRole("heading", { level: 1, name: "Riprendere l'allenamento?" })).toBeVisible();
  await expect(page.getByText("Era in pausa", { exact: false })).toBeVisible();
  await clock.run(30 * STEP);
  await page.getByRole("button", { name: "Termina e salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Riepilogo" })).toBeVisible();
  await expect(metricOf(page, "Durata")).toContainText("11:00");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  const [saved] = await storedSessions(page);
  expect(saved).toMatchObject({ closeReason: "stopped-early" });
  // 11:00 of training; each time the page was loaded on the stopped clock, booting it moved the clock by up to 50 ms (appBooted), hence the half-second margin.
  expect((saved as { activeSeconds: number }).activeSeconds).toBeCloseTo(660, 0);
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"))).toEqual([]);
});

test("signals: vibration and voice follow the 3-2-1 only when on, are remembered, and the screen is kept awake", async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w["__vibrations"] = [];
    w["__spoken"] = [];
    w["__beeps"] = 0;
    w["__wake"] = 0;
    Object.defineProperty(navigator, "vibrate", { value: (p: number[]) => ((w["__vibrations"] as number[][]).push(p), true), configurable: true });
    Object.defineProperty(window, "speechSynthesis", { value: { speak: (u: { text: string }) => (w["__spoken"] as string[]).push(u.text), cancel: () => undefined }, configurable: true });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class { text: string; lang = ""; volume = 1; constructor(text: string) { this.text = text; } }, configurable: true });
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ((w["__wake"] as number) += 1, { release: async () => undefined }) }, configurable: true });
    class FakeAudio {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = async () => undefined;
      close = async () => undefined;
      createGain() {
        return { gain: { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined }, connect: () => undefined };
      }
      createOscillator() {
        return { type: "sine", frequency: { value: 0 }, connect: () => undefined, start: () => ((w["__beeps"] as number) += 1), stop: () => undefined };
      }
    }
    Object.defineProperty(window, "AudioContext", { value: FakeAudio, configurable: true });
  });
  const read = <T,>(key: string) => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k] as T, key);
  const clock = await openOnClock(page, "/workout");
  await begin(page, "20s Z1");
  await expect(hero(page)).toHaveText("0:20");
  expect(await read<number>("__wake")).toBeGreaterThan(0);

  // Sound and vibration on, voice off: 3 at T+17 s.
  await clock.run(17_000);
  await expect.poll(() => read<number[][]>("__vibrations")).toContainEqual([40]);
  expect(await read<string[]>("__spoken")).toEqual([]);
  expect(await read<number>("__beeps")).toBeGreaterThan(0);

  await page.getByText("Segnali", { exact: true }).click();
  await page.getByRole("switch", { name: "Voce" }).click();
  await clock.run(1_000);
  await expect.poll(() => read<string[]>("__spoken")).toEqual(["Due"]);

  // Vibration off: «1» is spoken but does not vibrate.
  await page.getByRole("switch", { name: "Vibrazione" }).click();
  const before = (await read<number[][]>("__vibrations")).length;
  await clock.run(1_000);
  await expect.poll(() => read<string[]>("__spoken")).toEqual(["Due", "Uno"]);
  expect((await read<number[][]>("__vibrations")).length).toBe(before);
  await shot(page, "signals");

  // Remembered on the device.
  await reload(page);
  await page.getByRole("button", { name: "Riprendi", exact: true }).click();
  await page.getByText("Segnali", { exact: true }).click();
  await expect(page.getByRole("switch", { name: "Voce" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("switch", { name: "Vibrazione" })).toHaveAttribute("aria-checked", "false");
  expect(errors).toEqual([]);
});

test("every screen of Workout Live is usable on this device: touch targets, no sideways scroll, accessible, in each palette", async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const clock = await openOnClock(page, "/workout");
  const states: [string, () => Promise<void>][] = [];

  await expect(page.getByRole("heading", { level: 1, name: "Sessione" })).toBeVisible();
  await expectClean(page, "choice, empty");
  await shot(page, "choose-empty");
  await chooseScript(page, "# Forza e corsa\n10m Z1 \"riscaldamento\"\n3x8 Pull-up +10kg rir 2 rest 90s\nemom 6m (1x10 Push-up)\n4x (400mtr Z4, rest 60s)");
  await expect(page.getByRole("heading", { name: "Anteprima" })).toBeVisible();
  await expectClean(page, "choice, preview");
  await shot(page, "choose-preview");
  await page.getByLabel("Script dell'allenamento").fill("3x8 Pull-up\nemom (3x8 Dip)");
  await expect(page.getByText("Lo script non è ancora valido")).toBeVisible();
  await expectClean(page, "choice, invalid");
  await shot(page, "choose-invalid");
  await page.getByLabel("Script dell'allenamento").fill("3x8 Pull-up +10kg rir 2 rest 90s");
  await page.getByRole("button", { name: "Avvia", exact: true }).click();
  await expect(page.getByText("Pronto", { exact: true })).toBeVisible();
  await expectClean(page, "ready");
  await shot(page, "ready");
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByText("Serie 1 di 3", { exact: true })).toBeVisible();

  states.push(["set", async () => undefined]);
  await expectClean(page, "set");
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await reload(page);
    await page.getByRole("button", { name: "Riprendi", exact: true }).click();
    await expect(page.getByText("Serie 1 di 3", { exact: true })).toBeVisible();
    expect(await axeOnRunningClock(page), `set, palette ${palette}`).toEqual([]);
    await shot(page, `live-set-${palette}`);
  }
  await clock.run(15_000);
  await page.getByRole("button", { name: "Fatto", exact: true }).click();
  await expect(hero(page)).toHaveText("1:30");
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await reload(page);
    await page.getByRole("button", { name: "Riprendi", exact: true }).click();
    await expect(hero(page)).toBeVisible();
    expect(await axeOnRunningClock(page), `rest, palette ${palette}`).toEqual([]);
    expect(await smallTargets(page), `rest, palette ${palette}`).toEqual([]);
    await shot(page, `live-rest-${palette}`);
  }
  await page.getByRole("button", { name: "Pausa", exact: true }).click();
  await expectClean(page, "paused");
  await page.getByRole("button", { name: "Termina", exact: true }).click();
  await expect(page.getByText("Terminare l'allenamento?")).toBeVisible();
  await expectClean(page, "confirm end");
  await shot(page, "confirm-end");
  await page.getByRole("button", { name: "Sì, termina" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Riepilogo" })).toBeVisible();
  await expectClean(page, "summary");
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await reload(page);
    await expect(page.getByRole("heading", { level: 1, name: "Riepilogo" })).toBeVisible();
    expect(await axeOnRunningClock(page), `summary, palette ${palette}`).toEqual([]);
    await shot(page, `summary-${palette}`);
  }
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento salvato" })).toBeVisible();
  await expectClean(page, "saved");
  expect(errors).toEqual([]);
  void info;
  void states;
});
