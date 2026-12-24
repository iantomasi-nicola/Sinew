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
import { lookOnce, startReminders } from "./runner";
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
    expect(shown).toEqual([{ title: "Integratori delle 12:00", body: "Creatina, Vitamina D", tag: "supplements-2026-11-02-12:00", path: "/checkin/supplements" }]);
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
    expect(readSettings()).toEqual({ supplements: true, checkin: "08:00", journal: null, soreness: null });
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
