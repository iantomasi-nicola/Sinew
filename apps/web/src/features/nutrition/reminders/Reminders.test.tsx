import { supplementToData } from "@sinew/data";
import { createSupplement, NO_REMINDERS } from "@sinew/domain";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../../../data/AppData";
import { LocaleProvider } from "../../../i18n/LocaleProvider";
import { routes } from "../../../routes";
import { must, NOON, put, uuid } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";
import { reminderIcs } from "./ics";
import { NotifierProvider } from "./NotifierContext";
import type { Note, Notifier, Permission } from "./notify";
import { lookOnce, startReminders, takeDosesAt } from "./runner";
import { readSettings, writeLast, writeSettings } from "./settings";

/* Monday 2/11/2026. Creatine and vitamin D both at 12:00: one notification with both. */
let test: TestRuntime;
let shown: Note[];
const user = userEvent.setup({ advanceTimers: () => undefined });
function fake(first: Permission, answer: Permission = "granted"): Notifier & { asked: number } {
  let permission = first;
  return {
    asked: 0,
    permission: () => permission,
    async ask() {
      this.asked += 1;
      permission = answer;
      return permission;
    },
    show: async (note) => {
      shown.push(note);
      return true;
    },
  };
}
const today = "2026-11-02" as never;
const supplement = (n: number, name: string) => put(test, "supplements", uuid(n), supplementToData(must(createSupplement({ id: uuid(n), name, times: ["12:00"], days: [], withFood: false, active: true }))));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  localStorage.clear();
  shown = [];
  test = await createTestRuntime();
});
afterEach(() => vi.useRealTimers());

async function screenWith(notifier: Notifier): Promise<void> {
  const router = createMemoryRouter(routes, { initialEntries: ["/meals/reminders"] });
  render(
    <LocaleProvider initial="it">
      <NotifierProvider notifier={notifier}>
        <DataProvider boot={async () => test.runtime}>
          <RouterProvider router={router} />
        </DataProvider>
      </NotifierProvider>
    </LocaleProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "Promemoria" });
}

describe("the runner", () => {
  it("rings once for everything due at the same time, and not again at the next look", async () => {
    await supplement(501, "Creatina");
    await supplement(502, "Vitamina D");
    writeSettings({ ...NO_REMINDERS, supplements: true });
    writeLast({ day: today, minutes: 719 });
    const notifier = fake("granted");
    await lookOnce(test.runtime, notifier, { day: today, minutes: 720 });
    await lookOnce(test.runtime, notifier, { day: today, minutes: 721 });
    expect(shown).toEqual([{ title: "Integratori delle 12:00", body: "Creatina, Vitamina D", tag: "supplements-2026-11-02-12:00", path: "/checkin/supplements", taken: { day: "2026-11-02", clock: "12:00", label: "Preso" } }]);
  });
  it("the check-in reminder is silent once today's weight is there; without permission nothing is shown", async () => {
    writeSettings({ ...NO_REMINDERS, checkin: "12:00" });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("denied"), { day: today, minutes: 720 });
    expect(shown).toEqual([]);
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown.map((n) => n.path)).toEqual(["/checkin"]);
    await put(test, "weigh_ins", uuid(503), { id: uuid(503), day: today, weightKg: 70, source: "manual" });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown).toHaveLength(1);
  });
  it("the evening reminder rings only while nothing was written today, and opens the journal", async () => {
    writeSettings({ ...NO_REMINDERS, journal: "12:00" });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown.map((n) => [n.path, n.title])).toEqual([["/progress/journal", "Com'è andata oggi?"]]);
    await put(test, "journal_entries", uuid(510), { id: uuid(510), day: today, text: "Giornata buona", tags: [] });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown).toHaveLength(1);
  });
  it("the evening reminder also counts a feeling marked in «how you feel»", async () => {
    writeSettings({ ...NO_REMINDERS, journal: "12:00" });
    await put(test, "daily_wellness", uuid(511), { id: uuid(511), day: today, mood: { value: 4, source: "user", provenance: "user" } });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown).toEqual([]);
  });
  it("the morning soreness reminder needs a workout yesterday and no answer yet today, and opens the soreness screen", async () => {
    writeSettings({ ...NO_REMINDERS, soreness: "12:00" });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown).toEqual([]); // no workout yesterday: nothing to ask
    await put(test, "activities", uuid(512), { id: uuid(512), source: "manual", sport: "run", day: "2026-11-01", durationSeconds: 3000 });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown.map((n) => [n.path, n.title])).toEqual([["/progress/soreness", "Dolori?"]]);
    await put(test, "soreness_days", uuid(513), { id: uuid(513), day: today, groups: {} });
    writeLast({ day: today, minutes: 719 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 720 });
    expect(shown).toHaveLength(1); // answered today: not asked again
  });
  it("settings saved before the new reminders existed are read with them off", () => {
    localStorage.setItem("sinew.reminders", '{"supplements":true,"checkin":"08:00"}');
    expect(readSettings()).toEqual({ ...NO_REMINDERS, supplements: true, checkin: "08:00" });
  });
  it("starts and stops with the settings, and unreadable settings mean no reminders", async () => {
    localStorage.setItem("sinew.reminders", '{"supplements":"yes"}');
    expect(readSettings()).toEqual(NO_REMINDERS);
    const set = vi.spyOn(globalThis, "setInterval");
    const clear = vi.spyOn(globalThis, "clearInterval");
    const stop = startReminders(test.runtime, fake("granted"));
    expect(set).not.toHaveBeenCalled();
    writeSettings({ ...NO_REMINDERS, supplements: true });
    expect(set).toHaveBeenCalledTimes(1);
    writeSettings(NO_REMINDERS);
    expect(clear).toHaveBeenCalledTimes(1);
    stop();
    set.mockRestore();
    clear.mockRestore();
  });
});

describe("the runner: periodic reminders and the one before a session (SNW-2514)", () => {
  const every = (everyDays: number, clock = "12:00", since = "2026-11-01") => ({ everyDays, clock, since: since as never });
  const ring = async (settings: Parameters<typeof writeSettings>[0], minutes = 720): Promise<void> => {
    writeSettings(settings);
    writeLast({ day: today, minutes: minutes - 1 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes });
  };

  it("measures: rings while nothing is recorded, then stops for the interval after a body measurement or a weigh-in with body fat", async () => {
    await ring({ ...NO_REMINDERS, measures: every(14) });
    expect(shown.map((n) => [n.title, n.path])).toEqual([["Ora di misurarti", "/progress/measures"]]);
    // A plain weight is not a measurement of the body: still due.
    await put(test, "weigh_ins", uuid(510), { id: uuid(510), day: "2026-10-30", weightKg: 70, source: "manual" });
    shown = [];
    await ring({ ...NO_REMINDERS, measures: every(14) });
    expect(shown).toHaveLength(1);
    // With a body-fat reading on 25/10: 25/10 + 14 days = 8/11, so nothing rings on the 2nd.
    await put(test, "weigh_ins", uuid(511), { id: uuid(511), day: "2026-10-25", weightKg: 70, bodyFatPercent: 15, source: "manual" });
    shown = [];
    await ring({ ...NO_REMINDERS, measures: every(14) });
    expect(shown).toEqual([]);
  });

  it("health: rings until any pressure, glucose or blood test is recorded, and opens the health screen without saying what it is about", async () => {
    await ring({ ...NO_REMINDERS, health: every(7) });
    expect(shown.map((n) => [n.title, n.path])).toEqual([["Promemoria di misura", "/progress/health"]]);
    // Recorded on 27/10: 27/10 + 7 days = 3/11, so nothing rings on the 2nd.
    await put(test, "health_measurements", uuid(515), { id: uuid(515), day: "2026-10-27", kind: "pressure", systolic: 121, diastolic: 78 });
    shown = [];
    await ring({ ...NO_REMINDERS, health: every(7) });
    expect(shown).toEqual([]);
  });

  it("photos stop for the interval after a progress photo; the running test follows the latest test in the register", async () => {
    await put(test, "run_tests", uuid(521), { id: uuid(521), day: "2026-10-01", kind: "5k" });
    await put(test, "progress_photos", uuid(520), { id: uuid(520), day: "2026-10-20", view: "front", path: `progress/${"a".repeat(64)}.webp`, bytes: 1000, updatedAt: 1 });
    await ring({ ...NO_REMINDERS, photos: every(30), runTest: every(56) });
    // Photo 20/10 + 30 = 19/11: quiet. Test 1/10 + 56 = 26/11: quiet.
    expect(shown).toEqual([]);
    await ring({ ...NO_REMINDERS, photos: every(7), runTest: every(28) });
    expect(shown.map((n) => [n.title, n.path])).toEqual([["Foto di progresso", "/progress/photos"], ["Test di corsa", "/progress/runtests"]]);
  });

  it("before a session: rings the chosen time ahead, only for a hard or long one when asked, with its start time", async () => {
    const plan = (n: number, title: string, script: string, startTime: string) => put(test, "planned_workouts", uuid(n), { id: uuid(n), day: today, startTime, title, sport: "run", script, source: "local", sync: "local-only" });
    await plan(530, "Corsa facile", "30m Z2", "14:00");
    await plan(531, "Ripetute", "10m Z2 / 5x (3m 95% pace, 2m Z1)", "14:00");
    // 14:00 minus 2 h = 12:00 (minute 720).
    await ring({ ...NO_REMINDERS, preWorkout: { leadMinutes: 120, which: "hard-or-long" } });
    expect(shown.map((n) => [n.title, n.body])).toEqual([["Allenamento alle 14:00", "Ripetute"]]);
    shown = [];
    await ring({ ...NO_REMINDERS, preWorkout: { leadMinutes: 120, which: "all" } });
    expect(shown.map((n) => n.body).sort()).toEqual(["Corsa facile", "Ripetute"]);
  });

  it("older settings kept on the device, without the new fields, still read and turn nothing new on", () => {
    localStorage.setItem("sinew.reminders", '{"supplements":true,"checkin":"08:00"}');
    expect(readSettings()).toEqual({ ...NO_REMINDERS, supplements: true, checkin: "08:00" });
  });
});

describe("the person's own meal times (SNW-1101)", () => {
  const afterLunch = () => put(test, "supplements", uuid(510), supplementToData(must(createSupplement({ id: uuid(510), name: "Omega 3", times: ["~l+"], days: [], withFood: true, active: true }))));
  const mealTimes = () => put(test, "meal_times", "5e1f0000-0000-4000-8000-000000000007", { b: "07:00", l: "14:00", d: "20:00", bed: "23:00" });
  it("rings «after lunch» at the person's lunch time plus 30 minutes, not at the example one", async () => {
    await afterLunch();
    await mealTimes();
    writeSettings({ ...NO_REMINDERS, supplements: true });
    writeLast({ day: today, minutes: 779 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 780 });
    expect(shown).toHaveLength(0);
    writeLast({ day: today, minutes: 869 });
    await lookOnce(test.runtime, fake("granted"), { day: today, minutes: 870 });
    expect(shown.map((n) => n.title)).toEqual(["Integratori delle 14:30"]);
  });
  it("«Taken» on that notification ticks the dose at the person's time", async () => {
    await afterLunch();
    await mealTimes();
    expect(await takeDosesAt(test.runtime, "2026-11-02", "14:30", { day: today, minutes: 870 })).toBe(1);
  });
});

describe("«Taken» on the notification (SNW-2512)", () => {
  const intakes = async () => (await test.runtime.data.store.list("supplement_intakes")).filter((r) => !r.deleted).map((r) => (r.data as { supplementId: string; slot: string; day: string }));
  it("ticks the doses of that time that have no tick yet, once, and nothing for a time without doses", async () => {
    await supplement(501, "Creatina");
    await supplement(502, "Vitamina D");
    expect(await takeDosesAt(test.runtime, "2026-11-02", "12:00", { day: today, minutes: 720 })).toBe(2);
    expect((await intakes()).map((i) => i.supplementId).sort()).toEqual([uuid(501), uuid(502)]);
    // Tapping again (or on two devices) finds nothing left to tick.
    expect(await takeDosesAt(test.runtime, "2026-11-02", "12:00", { day: today, minutes: 721 })).toBe(0);
    expect(await intakes()).toHaveLength(2);
    expect(await takeDosesAt(test.runtime, "2026-11-02", "18:00", { day: today, minutes: 721 })).toBe(0);
  });
  it("refuses what is not a real day and time, and a day older than yesterday", async () => {
    await supplement(501, "Creatina");
    expect(await takeDosesAt(test.runtime, "2026-13-40", "12:00", { day: today, minutes: 720 })).toBe(0);
    expect(await takeDosesAt(test.runtime, "2026-11-02", "noon", { day: today, minutes: 720 })).toBe(0);
    expect(await takeDosesAt(test.runtime, { day: 1 }, 12, { day: today, minutes: 720 })).toBe(0);
    expect(await takeDosesAt(test.runtime, "2026-10-30", "12:00", { day: today, minutes: 720 })).toBe(0);
    expect(await intakes()).toEqual([]);
  });
  it("the page that rang it does the writing when the service worker passes the tap on", async () => {
    await supplement(501, "Creatina");
    const listeners = new Set<(event: MessageEvent<unknown>) => void>();
    const fakeWorker = { addEventListener: (_: string, l: (e: MessageEvent<unknown>) => void) => listeners.add(l), removeEventListener: (_: string, l: (e: MessageEvent<unknown>) => void) => listeners.delete(l) };
    Object.defineProperty(navigator, "serviceWorker", { value: fakeWorker, configurable: true });
    const stop = startReminders(test.runtime, fake("granted"));
    for (const l of listeners) l({ data: { type: "sinew:take-doses", day: "2026-11-02", clock: "12:00" } } as MessageEvent<unknown>);
    await waitFor(async () => expect(await intakes()).toHaveLength(1));
    stop();
    expect(listeners.size).toBe(0);
    Reflect.deleteProperty(navigator, "serviceWorker");
  });
});

describe("the screen: a read that fails (SNW-5300)", () => {
  it("says so and offers «Riprova», which reads again and shows the screen", async () => {
    const list = test.runtime.data.store.list.bind(test.runtime.data.store);
    let broken = true;
    vi.spyOn(test.runtime.data.store, "list").mockImplementation(async (collection: string) => {
      if (broken && collection === "supplements") throw new Error("disk");
      return list(collection);
    });
    const router = createMemoryRouter(routes, { initialEntries: ["/meals/reminders"] });
    render(
      <LocaleProvider initial="it">
        <NotifierProvider notifier={fake("granted")}>
          <DataProvider boot={async () => test.runtime}>
            <RouterProvider router={router} />
          </DataProvider>
        </NotifierProvider>
      </LocaleProvider>,
    );
    const retry = await screen.findByRole("button", { name: "Riprova" });
    broken = false;
    await user.click(retry);
    expect(await screen.findByRole("heading", { level: 1, name: "Promemoria" })).toBeTruthy();
  });
});

describe("the screen", () => {
  it("asks for the permission only when the first one is turned on, and keeps the choice", async () => {
    const notifier = fake("default");
    await screenWith(notifier);
    expect(notifier.asked).toBe(0);
    await user.click(await screen.findByRole("switch", { name: "Check-in" }));
    await waitFor(() => expect(readSettings()).toEqual({ ...NO_REMINDERS, checkin: "08:00" }));
    expect(notifier.asked).toBe(1);
    await user.click(await screen.findByRole("button", { name: "Prova una notifica" }));
    expect(await screen.findByText("Notifica inviata")).toBeTruthy();
  });
  it("the evening and morning reminders are off until turned on, then keep their time", async () => {
    await screenWith(fake("granted"));
    expect(readSettings()).toEqual(NO_REMINDERS);
    await user.click(await screen.findByRole("switch", { name: "Diario e come stai" }));
    await waitFor(() => expect(readSettings().journal).toBe("21:00"));
    await user.click(await screen.findByRole("switch", { name: "Dolori muscolari" }));
    await waitFor(() => expect(readSettings().soreness).toBe("08:30"));
    await user.click(screen.getByRole("switch", { name: "Dolori muscolari" }));
    await waitFor(() => expect(readSettings().soreness).toBeNull());
  });
  it("says what to do when they are blocked or missing", async () => {
    await screenWith(fake("denied"));
    expect(await screen.findByText(/blocca le notifiche/)).toBeTruthy();
  });
  it("makes the calendar file of the reminders that are on", async () => {
    await supplement(501, "Creatina");
    let file: Blob | null = null;
    URL.createObjectURL = (blob) => {
      file = blob as Blob;
      return "blob:x";
    };
    URL.revokeObjectURL = () => undefined;
    await screenWith(fake("granted"));
    await user.click(await screen.findByRole("button", { name: "Scarica il file .ics" }));
    expect(await screen.findByText(/Accendi almeno un promemoria/)).toBeTruthy();
    act(() => void writeSettings({ ...NO_REMINDERS, supplements: true }));
    await user.click(screen.getByRole("button", { name: "Scarica il file .ics" }));
    await screen.findByText("File creato. Eventi che si ripetono: 1.");
    expect(await (file as unknown as Blob).text()).toContain("SUMMARY:Creatina");
  });
});

describe("the screen: periodic reminders", () => {
  it("turns on measures with a default interval and time, changes them, and marks the running test", async () => {
    await screenWith(fake("granted"));
    await user.click(await screen.findByRole("switch", { name: "Misure del corpo" }));
    await waitFor(() => expect(readSettings().measures).toEqual({ everyDays: 14, clock: "09:00", since: today }));
    await user.click(screen.getByRole("radio", { name: "30 giorni" }));
    await waitFor(() => expect(readSettings().measures?.everyDays).toBe(30));
    await user.click(screen.getByRole("switch", { name: "Test di corsa" }));
    expect(await screen.findByText("Nessun test segnato.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Test fatto oggi" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("run_tests")).map((r) => (r.data as { day: string }).day)).toEqual([today]));
    expect(await screen.findByText("Segnato: test fatto oggi.")).toBeTruthy();
  });
  it("the before-a-session choice: off by default, then 2 h and hard-or-long, editable", async () => {
    await screenWith(fake("granted"));
    expect(screen.queryByRole("radiogroup", { name: "Anticipo" })).toBeNull();
    await user.click(await screen.findByRole("switch", { name: "Prima di un allenamento" }));
    await waitFor(() => expect(readSettings().preWorkout).toEqual({ leadMinutes: 120, which: "hard-or-long" }));
    await user.click(screen.getByRole("radio", { name: "1,5 h" }));
    await user.click(screen.getByRole("radio", { name: "Tutte" }));
    await waitFor(() => expect(readSettings().preWorkout).toEqual({ leadMinutes: 90, which: "all" }));
  });
  it("a calendar file with a cadence repeats every N days", async () => {
    let file: Blob | null = null;
    URL.createObjectURL = (blob) => {
      file = blob as Blob;
      return "blob:x";
    };
    URL.revokeObjectURL = () => undefined;
    await screenWith(fake("granted"));
    act(() => void writeSettings({ ...NO_REMINDERS, photos: { everyDays: 30, clock: "09:00", since: today } }));
    await user.click(screen.getByRole("button", { name: "Scarica il file .ics" }));
    await screen.findByText("File creato. Eventi che si ripetono: 1.");
    const text = await (file as unknown as Blob).text();
    expect(text).toContain("RRULE:FREQ=DAILY;INTERVAL=30");
    expect(text).toContain("SUMMARY:Foto di progresso");
  });
});

describe("the calendar file", () => {
  it("is one repeating event per group, with an alarm at its time", () => {
    const text = reminderIcs([{ kind: "supplements", clock: "07:30", days: [1, 3], since: "2026-11-03" as never, names: ["A, B"] }], { stamp: "20261102T110000Z", title: (r) => r.names.join() });
    expect(text.split("\r\n")).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sinew//Reminders//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT", "UID:reminder-supplements-0730-TUTH-2026-11-03@sinew.local", "DTSTAMP:20261102T110000Z", "DTSTART:20261103T073000", "DURATION:PT5M", "RRULE:FREQ=WEEKLY;BYDAY=TU,TH", "SUMMARY:A\\, B", "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:A\\, B", "TRIGGER:PT0S", "END:VALARM", "END:VEVENT", "END:VCALENDAR", "",
    ]);
  });
});
