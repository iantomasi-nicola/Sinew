import { workoutSessionFromData, workoutSessionToData } from "@sinew/data";
import { parseScript, type IsoDate } from "@sinew/domain";
import { apply as liveApply, start as liveStart, toSavedSession } from "@sinew/domain/live-workout";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { put, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { startSession, step } from "./model";
import { clearSession, loadSession, saveSeen, saveSession, SEEN_KEY, SESSION_KEY } from "./storage";
import { localDay } from "./planned";
import { openRoute, seedPlanned } from "./test-render";

/** A fixed morning. Only `Date` is faked: the timers are real, so the screen's own 250 ms tick reads the clock we set. */
const T0 = new Date(2026, 10, 3, 8, 0, 0).getTime();
const at = (seconds: number): number => T0 + seconds * 1000;

async function sessionsStored(test: Awaited<ReturnType<typeof createTestRuntime>>) {
  const records = await test.runtime.data.store.list("workout_sessions");
  return records.map((r) => {
    const made = workoutSessionFromData(r.data);
    if (!made.ok) throw new Error(made.error);
    return made.value;
  });
}

const FORCE = "3x8 Pull-up +10kg rir 2 rest 90s";

async function chooseScript(text: string): Promise<void> {
  await userEvent.click(await screen.findByRole("radio", { name: "Script" }));
  const box = await screen.findByLabelText("Script dell'allenamento");
  await userEvent.click(box);
  await userEvent.paste(text);
}

/** The value of a Metric by its label (the summary also lists the same time in the rows). */
const metric = (label: string): string | undefined => screen.getByText(label, { selector: "dt" }).closest("dl")?.querySelector("dd")?.textContent ?? undefined;

/** The big figure of the phase: the Metric value that follows the label «Rimanente». */
const remaining = async (): Promise<string> => (await screen.findByText("Rimanente")).closest("dl")?.querySelector("dd")?.textContent ?? "";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  clearSession();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Workout: choose and start", () => {
  it("shows the preview of a script and starts it: 5 steps, 3 sets, the shape of 3 sets with 90 s rests", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript(FORCE);
    // 3 sets and 2 rests between them (none after the last).
    const facts = await screen.findByRole("heading", { name: "Anteprima" });
    const panel = facts.closest("section");
    expect(panel).not.toBeNull();
    expect(within(panel as HTMLElement).getByText("Fasi").nextElementSibling?.textContent).toBe("5");
    expect(within(panel as HTMLElement).getByText("Serie e intervalli").nextElementSibling?.textContent).toBe("3");
    await userEvent.click(screen.getByRole("button", { name: "Avvia" }));
    expect(await screen.findByRole("heading", { name: "Pronto" }).catch(() => null)).toBeNull();
    expect(await screen.findByText("Pronto")).toBeTruthy();
    expect(loadSession()?.state.phases).toHaveLength(5);
  });

  it("explains an invalid script by line and column, and does not let it start", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("3x8 Pull-up\nemom (3x8 Dip)");
    expect(await screen.findByText("Lo script non è ancora valido")).toBeTruthy();
    expect(screen.getByText(/Riga 2, colonna 1/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Avvia" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers the workout planned for today, already chosen: one tap to start", async () => {
    const test = await createTestRuntime();
    await seedPlanned(test, localDay(Date.now()), "Corsa facile", "30m Z2");
    await seedPlanned(test, "2099-01-01" as IsoDate, "Lontano", "10m Z1");
    await openRoute("/workout", test);
    expect((await screen.findAllByText("Corsa facile")).length).toBeGreaterThan(0);
    expect((await screen.findByRole("button", { name: "Scelto" })).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Avvia" }));
    await screen.findByText("Pronto");
    expect(loadSession()?.state.title).toBe("Corsa facile");
    expect(loadSession()?.state.phases[0]?.durationSeconds).toBe(1800);
  });

  it("writes the day and the sport of a planned workout in words, not as the stored «2026-12-21» and «running»", async () => {
    const test = await createTestRuntime();
    await seedPlanned(test, localDay(Date.now() + 86_400_000), "Corsa facile", "30m Z2", "running");
    await openRoute("/workout", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Pianificati" }));
    const row = (await screen.findAllByText("Corsa facile"))[0]?.closest("li");
    expect(row).not.toBeNull();
    const text = row?.textContent ?? "";
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(text).not.toContain("running");
    expect(text).toContain("Corsa");
  });

  it("opens on the planned workout named in the link (the one Today points at), not on the first of the day", async () => {
    const test = await createTestRuntime();
    await seedPlanned(test, localDay(Date.now()), "Corsa facile", "30m Z2");
    const second = await seedPlanned(test, localDay(Date.now()), "Forza di prova", "20m Z1");
    await openRoute(`/workout?planned=${second}`, test);
    expect((await screen.findAllByText("Forza di prova")).length).toBeGreaterThan(0);
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await screen.findByText("Pronto");
    expect(loadSession()?.state.title).toBe("Forza di prova");
    expect(loadSession()?.state.phases[0]?.durationSeconds).toBe(1200);
  });

  it("does not let a second session replace one in progress: it offers to resume it", async () => {
    const test = await createTestRuntime();
    const made = startSession(parsed("10m Z1"), at(0), { sessionId: "00000000-0000-4000-8000-0000000000aa" });
    if (!made.ok) throw new Error("start");
    saveSession(made.value);
    await openRoute("/workout", test);
    expect(await screen.findByText("Hai un allenamento in corso")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Riprendi" }).getAttribute("href")).toBe("/workout/live");
    expect(screen.queryByRole("button", { name: "Avvia" })).toBeNull();
  });
});

function parsed(text: string) {
  const r = parseScript(text);
  if (!r.ok) throw new Error("script");
  return r.value;
}

describe("Workout live: a strength session from start to the log", () => {
  it("runs 3x8 Pull-up +10kg with 90 s rests: values by hand, then saved to the log", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript(FORCE);
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));

    // Set 1: the plan fills the fields; the athlete did 7 at 12 kg.
    expect(await screen.findByText("Serie 1 di 3")).toBeTruthy();
    expect((screen.getByLabelText("Ripetizioni") as HTMLInputElement).value).toBe("8");
    expect((screen.getByLabelText("Carico (kg)") as HTMLInputElement).value).toBe("10");
    await userEvent.clear(screen.getByLabelText("Ripetizioni"));
    await userEvent.type(screen.getByLabelText("Ripetizioni"), "7");
    await userEvent.click(screen.getByRole("button", { name: "2,5 kg in più" }));
    expect((screen.getByLabelText("Carico (kg)") as HTMLInputElement).value).toBe("12,5");
    await userEvent.click(screen.getByRole("button", { name: "2,5 kg in meno" }));
    vi.setSystemTime(at(20));
    await userEvent.click(screen.getByRole("button", { name: "Fatto" }));

    // 90 s of rest from T0 + 20 s; at T0 + 50 s there are 60 s left.
    await waitFor(async () => expect(await remaining()).toBe("1:30"));
    vi.setSystemTime(at(50));
    await waitFor(async () => expect(await remaining()).toBe("1:00"));

    // The rest ends by itself at T0 + 110 s: set 2 starts with the load of set 1 (10 -> typed 10: unchanged here, so 10).
    vi.setSystemTime(at(111));
    expect(await screen.findByText("Serie 2 di 3")).toBeTruthy();
    expect((screen.getByLabelText("Ripetizioni") as HTMLInputElement).value).toBe("8");
    vi.setSystemTime(at(140));
    await userEvent.click(screen.getByRole("button", { name: "Fatto" }));

    // Rest ends at T0 + 230 s; set 3 begins; the athlete ends the workout at T0 + 260 s.
    vi.setSystemTime(at(231));
    expect(await screen.findByText("Serie 3 di 3")).toBeTruthy();
    vi.setSystemTime(at(260));
    await userEvent.click(screen.getByRole("button", { name: "Termina" }));
    expect(screen.getByText("Terminare l'allenamento?")).toBeTruthy();
    // The safe answer has the focus.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Continua" }));
    await userEvent.click(screen.getByRole("button", { name: "Sì, termina" }));

    // Summary: 260 s of training, 180 s of rest, 2 done and 1 half done.
    expect(await screen.findByRole("heading", { level: 1, name: "Riepilogo" })).toBeTruthy();
    expect(metric("Durata")).toMatch(/^4:20/);
    expect(screen.getByText("2 fatte · 1 a metà")).toBeTruthy();
    expect(await sessionsStored(test)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Allenamento salvato")).toBeTruthy();
    const [saved, ...others] = await sessionsStored(test);
    expect(others).toEqual([]);
    expect(saved).toMatchObject({ activeSeconds: 260, restSeconds: 180, pausedSeconds: 0, totalSeconds: 260, closeReason: "stopped-early", counts: { done: 2, skipped: 0, partial: 1, notDone: 0 } });
    expect(saved?.sets.map((s) => s.outcome)).toEqual(["done", "done", "partial"]);
    expect(saved?.sets[0]?.result).toMatchObject({ reps: 7, loadKg: 10 });
    expect(saved?.sets[1]?.result).toMatchObject({ reps: 8, loadKg: 10 });
  });

  it("takes a saved session back out of the log, and the same session can be saved again without duplicating it", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("1x5 Squat");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(30));
    await userEvent.click(await screen.findByRole("button", { name: "Fatto" }));
    expect(await screen.findByText("Allenamento completato: controlla e salva.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Allenamento salvato");
    expect(await sessionsStored(test)).toHaveLength(1);
    const id = (await sessionsStored(test))[0]?.id;

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Riepilogo" })).toBeTruthy();
    expect(await sessionsStored(test)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Allenamento salvato");
    const again = await sessionsStored(test);
    expect(again).toHaveLength(1);
    expect(again[0]?.id).toBe(id);
  });

  it("SNW-5601: after saving, the effort is asked with one tap, is optional, and can be taken back; «Torna a Oggi» stays", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("1x5 Squat");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(30));
    await userEvent.click(await screen.findByRole("button", { name: "Fatto" }));
    await userEvent.click(await screen.findByRole("button", { name: "Salva" }));
    await screen.findByText("Allenamento salvato");
    expect(await test.runtime.data.store.list("session_efforts")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "7" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("session_efforts")).toHaveLength(1));
    const [row] = await test.runtime.data.store.list("session_efforts");
    expect(row?.id).toBe((await sessionsStored(test))[0]?.id);
    expect(row?.data).toMatchObject({ rpe: 7 });
    expect(screen.getByRole("button", { name: "7" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Torna a Oggi" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "7" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("session_efforts")).filter((r) => !r.deleted)).toEqual([]));
  });

  async function savedWorkout(test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<void> {
    await openRoute("/workout", test);
    await chooseScript("1x5 Squat");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(30));
    await userEvent.click(await screen.findByRole("button", { name: "Fatto" }));
    await userEvent.click(await screen.findByRole("button", { name: "Salva" }));
    await screen.findByText("Allenamento salvato");
  }

  it("SNW-5601: the 30-minute reminder is off by default and stays off when the browser has no notifications", async () => {
    localStorage.clear();
    const test = await createTestRuntime();
    await savedWorkout(test);
    const remind = screen.getByRole("switch", { name: "Ricordamelo dopo 30 minuti" });
    expect(remind.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(remind);
    expect((await screen.findByRole("alert")).textContent).toMatch(/non permette le notifiche/);
    expect(remind.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("sinew.effortReminder")).toBeNull();
    expect(localStorage.getItem("sinew.effortReminder.pending")).toBeNull();
  });

  it("SNW-5601: with the permission granted the reminder is kept for 30 minutes from the save, and answering the effort cancels it", async () => {
    localStorage.clear();
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { serviceWorker: {} }));
    try {
      const test = await createTestRuntime();
      await savedWorkout(test);
      await userEvent.click(screen.getByRole("switch", { name: "Ricordamelo dopo 30 minuti" }));
      await waitFor(() => expect(JSON.parse(localStorage.getItem("sinew.effortReminder.pending") ?? "null")).toMatchObject({ dueAtMs: at(30) + 30 * 60_000 }));
      await userEvent.click(screen.getByRole("button", { name: "6" }));
      await waitFor(() => expect(localStorage.getItem("sinew.effortReminder.pending")).toBeNull());
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  });

  it("takes the last action back, and the discard needs an explicit yes and can be undone too", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript(FORCE);
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(10));
    await userEvent.click(await screen.findByRole("button", { name: "Fatto" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Recupero" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Annulla l'ultima" }));
    expect(await screen.findByText("Serie 1 di 3")).toBeTruthy();

    vi.setSystemTime(at(20));
    await userEvent.click(screen.getByRole("button", { name: "Termina" }));
    await userEvent.click(screen.getByRole("button", { name: "Sì, termina" }));
    await screen.findByRole("heading", { level: 1, name: "Riepilogo" });
    await userEvent.click(screen.getByRole("button", { name: "Scarta" }));
    // Nothing happens until the explicit yes.
    expect(screen.getByText("Scartare l'allenamento?")).toBeTruthy();
    expect(loadSession()?.state.status).toBe("finishing");
    await userEvent.click(screen.getByRole("button", { name: "Sì, scarta" }));
    expect(await screen.findByText("Allenamento scartato")).toBeTruthy();
    expect(await sessionsStored(test)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Riepilogo" })).toBeTruthy();
  });

  it("leaves the session as it was when the save fails, so nothing is lost", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("1x5 Squat");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(30));
    await userEvent.click(await screen.findByRole("button", { name: "Fatto" }));
    await screen.findByText("Allenamento completato: controlla e salva.");
    const write = vi.spyOn(test.store, "write").mockRejectedValue(new Error("disk full"));
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Non sono riuscito a salvare/);
    write.mockRestore();
    expect(await screen.findByText(/Non sono riuscito a salvare/)).toBeTruthy();
    expect(loadSession()?.state.status).toBe("finishing");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Allenamento salvato")).toBeTruthy();
  });
});

describe("Workout live: time", () => {
  it("counts down from the clock, freezes in a pause and does not count the pause", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("10m Z1");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    await waitFor(async () => expect(await remaining()).toBe("10:00"));
    vi.setSystemTime(at(120));
    await waitFor(async () => expect(await remaining()).toBe("8:00"));
    await userEvent.click(screen.getByRole("button", { name: "Pausa" }));
    expect(await screen.findByText("In pausa")).toBeTruthy();
    vi.setSystemTime(at(600));
    // Ten minutes later it is still 8:00.
    expect(await remaining()).toBe("8:00");
    await userEvent.click(screen.getByRole("button", { name: "Riprendi" }));
    vi.setSystemTime(at(660));
    await waitFor(async () => expect(await remaining()).toBe("7:00"));
  });

  it("does not break when the device clock goes back: the session keeps the latest instant it knows", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("10m Z1");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(60));
    await waitFor(async () => expect(await remaining()).toBe("9:00"));
    await userEvent.click(screen.getByRole("button", { name: "Pausa" }));
    vi.setSystemTime(at(10));
    await userEvent.click(await screen.findByRole("button", { name: "Riprendi" }));
    expect(screen.queryByText("Questa azione non è possibile adesso.")).toBeNull();
    expect(loadSession()?.state.status).toBe("running");
    expect(loadSession()?.state.clockMs).toBe(at(60));
  });

  it("finishes by itself when the last phase runs out, and shows the summary even if the page was in the background", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("2m Z1");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    vi.setSystemTime(at(500));
    expect(await screen.findByText("Allenamento completato: controlla e salva.")).toBeTruthy();
    // The end is written down at the instant it happened, not when the page noticed.
    await waitFor(() => expect(loadSession()?.state.status).toBe("finishing"));
    expect(loadSession()?.state.closing).toEqual({ atMs: at(120), reason: "completed" });
    expect(metric("Durata")).toMatch(/^2:00/);
  });
});

describe("Workout live: the signals", () => {
  it("vibrates and speaks the 3-2-1 before the end of a timed phase, only if each is on, and remembers the choice", async () => {
    const vibrate = vi.fn(() => true);
    const speak = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} lang = ""; volume = 1 });
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("20s Z1");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    await screen.findByText("Rimanente");
    vibrate.mockClear();

    // Voice is off by default: the vibration for «3» comes, the voice does not.
    vi.setSystemTime(at(17));
    await waitFor(() => expect(vibrate).toHaveBeenCalledWith([40]));
    expect(speak).not.toHaveBeenCalled();

    await userEvent.click(screen.getByText("Segnali"));
    await userEvent.click(screen.getByRole("switch", { name: "Voce" }));
    expect(JSON.parse(localStorage.getItem("sinew.workout.signals.v1") ?? "{}")).toMatchObject({ voice: true, sound: true, vibration: true });
    vi.setSystemTime(at(18));
    await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    expect((speak.mock.calls[0] as unknown as [{ text: string }])[0].text).toBe("Due");

    // Vibration off: the next cue does not vibrate.
    await userEvent.click(screen.getByRole("switch", { name: "Vibrazione" }));
    vibrate.mockClear();
    vi.setSystemTime(at(19));
    await waitFor(() => expect(speak).toHaveBeenCalledTimes(2));
    expect(vibrate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "vibrate");
  });

  it("does not replay the cues it missed while the page was in the background", async () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    const test = await createTestRuntime();
    await openRoute("/workout", test);
    await chooseScript("10m Z1");
    await userEvent.click(await screen.findByRole("button", { name: "Avvia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Inizia" }));
    await screen.findByText("Rimanente");
    vibrate.mockClear();
    // Five minutes pass in one jump: the 3-2-1 of the end are far away; and a jump over a cue is not announced late.
    vi.setSystemTime(at(300));
    await waitFor(async () => expect(await remaining()).toBe("5:00"));
    expect(vibrate).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, "vibrate");
  });
});

describe("Workout live: found again after a reload", () => {
  let n = 0;
  /** A session begun at T0 and found in storage; every test has its own id because the screen remembers the ones it already asked about. */
  function running(): void {
    const made = startSession(parsed("10m Z1 / 5m Z2"), at(0), { sessionId: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}` });
    if (!made.ok) throw new Error("start");
    const begun = step(made.value, { type: "begin" }, at(0));
    if (!begun.ok) throw new Error("begin");
    saveSession(begun.value);
    clearMemoryCopy();
  }

  /** Opening the page again forgets the in-memory copy: what the device kept is what is read. */
  function clearMemoryCopy(): void {
    const raw = localStorage.getItem(SESSION_KEY);
    const seen = localStorage.getItem(SEEN_KEY);
    clearSession();
    if (raw !== null) localStorage.setItem(SESSION_KEY, raw);
    if (seen !== null) localStorage.setItem(SEEN_KEY, seen);
  }

  it("asks before going on, plays nothing meanwhile, and resumes by the clock", async () => {
    running();
    saveSeen(at(60));
    const test = await createTestRuntime();
    vi.setSystemTime(at(300));
    await openRoute("/workout/live", test);
    expect(await screen.findByRole("heading", { level: 1, name: "Riprendere l'allenamento?" })).toBeTruthy();
    expect(screen.getByText(/Ultima attività: 08:01/)).toBeTruthy();
    expect(screen.getByText(/Adesso saresti a: Intervallo/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Riprendi" }));
    // Started at T0 + 0, now T0 + 300 s: 5:00 of the 10 minutes are left.
    await waitFor(async () => expect(await remaining()).toBe("5:00"));
  });

  it("finishes at the last moment the app was seen alive, not now: the time away is not training", async () => {
    running();
    saveSeen(at(60));
    const test = await createTestRuntime();
    vi.setSystemTime(at(3600));
    await openRoute("/workout/live", test);
    await screen.findByText("Riprendere l'allenamento?");
    await userEvent.click(screen.getByRole("button", { name: "Termina e salva" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Riepilogo" })).toBeTruthy();
    expect(metric("Durata")).toMatch(/^1:00/);
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Allenamento salvato");
    const [saved] = await sessionsStored(test);
    expect(saved).toMatchObject({ activeSeconds: 60, totalSeconds: 60, closeReason: "stopped-early", startedAtMs: at(0), finishedAtMs: at(60) });
  });

  it("discards only with an explicit yes, and the discard can be undone", async () => {
    running();
    const test = await createTestRuntime();
    vi.setSystemTime(at(100));
    await openRoute("/workout/live", test);
    await screen.findByText("Riprendere l'allenamento?");
    await userEvent.click(screen.getByRole("button", { name: "Scarta" }));
    expect(loadSession()?.state.status).toBe("running");
    await userEvent.click(screen.getByRole("button", { name: "Sì, scarta" }));
    expect(await screen.findByText("Allenamento scartato")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByText("Rimanente")).toBeTruthy();
    expect(loadSession()?.state.status).toBe("running");
  });

  it("the pre-start page says what to do next time for each exercise of the script, from the last session (SCI-TR-05), next to the planned load; nothing for an exercise never done", async () => {
    const test = await createTestRuntime();
    const parsed = parseScript("2x10 Pull-up +40kg");
    if (!parsed.ok) throw new Error("script");
    const made = liveStart(parsed.value, at(0), { sessionId: "00000000-0000-4000-8000-0000000000a1" });
    if (!made.ok) throw new Error("start");
    let state = made.value;
    for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 10, loadKg: 40 }], [60, { type: "finish" }]] as const) {
      const next = liveApply(state, event, at(dt));
      if (!next.ok) throw new Error(`apply ${JSON.stringify(next.error)}`);
      state = next.value;
    }
    const saved = toSavedSession(state);
    if (!saved.ok) throw new Error("save");
    await test.runtime.data.store.write([{ collection: "workout_sessions", id: saved.value.id, data: workoutSessionToData(saved.value), hlc: test.runtime.data.ctx.clock.tick(), deleted: false }]);
    await openRoute("/workout", test);
    await chooseScript("3x8 Pull-up +40kg rir 2\n3x8 Dips bw");
    const section = (await screen.findByRole("heading", { name: "La prossima volta" })).closest("section") as HTMLElement;
    expect(within(section).getByText("Previsto 40 kg")).toBeTruthy();
    expect(within(section).getByText(/Sali da 40 a 42 kg/)).toBeTruthy();
    expect(within(section).queryByText("Dips")).toBeNull();
  });

  it("shows an empty state, with the way to choose a workout, when there is nothing to follow", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout/live", test);
    expect(await screen.findByText("Nessun allenamento in corso")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Scegli un allenamento" }).getAttribute("href")).toBe("/workout");
  });

  it("is in English when the language is English", async () => {
    const test = await createTestRuntime();
    await openRoute("/workout", test, "en");
    expect(screen.getByRole("heading", { level: 1, name: "Session" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("radio", { name: "Script" }));
    expect(await screen.findByLabelText("Workout script")).toBeTruthy();
  });
});

describe("the soreness reminder on the choice screen (SNW-3411)", () => {
  it("names yesterday's recorded groups with their level, never changes the workout, and links to the soreness screen", async () => {
    const test = await createTestRuntime();
    await put(test, "soreness_days", uuid(701), { id: uuid(701), day: "2026-11-02", groups: { quadriceps: 2, calves: 1 } });
    await openRoute("/workout", test);
    expect(await screen.findByText(/Dolori segnati ieri: Quadricipiti \(moderato\), Polpacci \(lieve\)\./)).toBeTruthy();
    expect(screen.getByText(/Sinew non cambia l'allenamento/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Vedi i dolori" }).getAttribute("href")).toBe("/progress/soreness");
  });
  it("today's answer wins over yesterday's; «no soreness», an overall-only day or nothing at all shows no note", async () => {
    const test = await createTestRuntime();
    await put(test, "soreness_days", uuid(702), { id: uuid(702), day: "2026-11-02", groups: { glutes: 3 } });
    await put(test, "soreness_days", uuid(703), { id: uuid(703), day: "2026-11-03", groups: { chest: 1 } });
    await openRoute("/workout", test);
    expect(await screen.findByText(/Dolori segnati oggi: Petto \(lieve\)\./)).toBeTruthy();
    expect(screen.queryByText(/Glutei/)).toBeNull();
    cleanup();
    const none = await createTestRuntime();
    await put(none, "soreness_days", uuid(704), { id: uuid(704), day: "2026-11-03", groups: {} });
    await put(none, "soreness_days", uuid(705), { id: uuid(705), day: "2026-11-02", groups: {}, groupsKnown: false, overall: 7 });
    await openRoute("/workout", none);
    await screen.findByRole("radiogroup", { name: "Origine" }).catch(() => screen.findByRole("heading", { level: 1 }));
    expect(screen.queryByText(/Dolori segnati/)).toBeNull();
  });
});
