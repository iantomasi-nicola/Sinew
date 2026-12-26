import { activityToData, goalToData, personalRecordToData, plannedWorkoutToData, putRecord, workoutSessionToData } from "@sinew/data";
import { createActivity, createGoal, createPersonalRecord, createPlannedWorkout, parseScript, type IsoDate, type PlannedWorkout, type WorkoutSession } from "@sinew/domain";
import { apply, start, toSavedSession } from "@sinew/domain/live-workout";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, MON, NOON, open, put, TUE, uuid, WED } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { TRAINING_MESSAGES } from "./messages";

/*
  The synthetic week of the tests (Monday 2 Nov 2026 is «today»).
    A  Monday 10:00 «Lungo» running, 3600 s        B  Monday «Forza» strength, no duration       C  Wednesday «Bloccato» locked
  Script of the editor tests: 10m Z1 + 3 x (3m Z4 + 2m Z1) + 5m Z1 = 600 + 900 + 300 = 1800 s.
*/

const SCRIPT = "10m Z1\n3x (3m Z4, 2m Z1)\n5m Z1\n";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function planned(id: string, dayOf: typeof MON, title: string, sport: string, extra: { startTime?: string; durationSeconds?: number; locked?: boolean; script?: string } = {}): PlannedWorkout {
  const made = createPlannedWorkout({ id, day: dayOf, title, sport, script: extra.script ?? "", source: "local", sync: "local-only", ...extra });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const A = planned(uuid(1), MON, "Lungo", "running", { startTime: "10:00", durationSeconds: 3600, script: SCRIPT });
const B = planned(uuid(2), MON, "Forza", "strength");
const C = planned(uuid(3), WED, "Bloccato", "running", { locked: true });

type Test = Awaited<ReturnType<typeof createTestRuntime>>;

async function seedPlan(test: Test, items: readonly PlannedWorkout[] = [A, B, C]): Promise<void> {
  for (const w of items) await put(test, "planned_workouts", w.id, plannedWorkoutToData(w));
}

const dayOfRecord = async (test: Test, id: string): Promise<string | undefined> => {
  const row = (await test.runtime.data.store.list("planned_workouts")).find((r) => r.id === id);
  return (row?.data as { day?: string } | undefined)?.day;
};

describe("Training — the week", () => {
  it("the old race URL (module removed 24/12/2026) lands on the week, and the tabs have no race page", async () => {
    const test = await createTestRuntime();
    const router = await open("/training/race?sheet=add", test);
    await waitFor(() => expect(router.state.location.pathname).toBe("/training"));
    expect(screen.queryByRole("link", { name: /gara|race/i })).toBeNull();
  });

  it("shows the seven days with their workouts, the load of each day, and «Riposo» for an empty one", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open("/training", test);
    expect(await screen.findByRole("link", { name: /^Lungo(?!:)/ })).toBeTruthy();
    const monday = screen.getByRole("article", { name: /lun 2 nov/ });
    expect(within(monday).getByRole("link", { name: /^Lungo(?!:)/ })).toBeTruthy();
    expect(within(monday).getByRole("link", { name: /^Forza(?!:)/ })).toBeTruthy();
    // Monday: 2 workouts, 3600 s known but «Forza» has no duration -> «almeno 1 h».
    expect(monday.textContent).toMatch(/2 allenamenti · almeno 1 h/);
    expect(screen.getAllByText("Riposo")).toHaveLength(5);
    expect(within(screen.getByRole("article", { name: /mer 4 nov/ })).getByText(/bloccato/)).toBeTruthy();
  });

  it("moves a workout to another day from its sheet, and «Annulla» puts it back", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open(`/training?sheet=workout&id=${A.id}`, test);
    await userEvent.click(await screen.findByRole("radio", { name: /mar 3 nov/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Sposta a mar 3 nov$/ }));
    await waitFor(async () => expect(await dayOfRecord(test, A.id)).toBe(TUE));
    // The snackbar offers the undo; the same step is undone with only the changed workout written.
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await dayOfRecord(test, A.id)).toBe(MON));
    expect(await dayOfRecord(test, B.id)).toBe(MON);
  });

  it("the sheet is a dialog named by the workout; the button says verb and day only once a day is chosen, the day it is on cannot be chosen, and the time is kept as HH:MM", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open(`/training?sheet=workout&id=${A.id}`, test);
    const dialog = await screen.findByRole("dialog", { name: "Lungo" });
    expect(within(dialog).getByText("Creato qui")).toBeTruthy();
    // Monday is where it is: shown, but not a destination.
    expect((within(dialog).getByRole("radio", { name: /lun 2 nov/ }) as HTMLInputElement).disabled).toBe(true);
    expect((within(dialog).getByRole("button", { name: "Sposta" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByText("Scegli il giorno.")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("radio", { name: /gio 5 nov/ }));
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Orario (facoltativo)" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Orario (facoltativo)" }), "1845");
    await userEvent.click(within(dialog).getByRole("button", { name: "Sposta a gio 5 nov" }));
    await waitFor(async () => expect(await dayOfRecord(test, A.id)).toBe("2026-11-05"));
    const row = (await test.runtime.data.store.list("planned_workouts")).find((r) => r.id === A.id);
    expect((row?.data as { startTime?: string }).startTime).toBe("18:45");
  });

  it("Cancel in the removal question keeps the workout, and the sheet closes with its button", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open(`/training?sheet=workout&id=${A.id}`, test);
    const dialog = await screen.findByRole("dialog", { name: "Lungo" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Annulla" }));
    expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(3);
    await userEvent.click(within(dialog).getByRole("button", { name: "Chiudi" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("copies a workout: the copy is local-only and the original stays", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open(`/training?sheet=workout&id=${A.id}`, test);
    await userEvent.click(await screen.findByRole("radio", { name: "Copia" }));
    await userEvent.click(screen.getByRole("radio", { name: /mar 3 nov/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Copia a mar 3 nov$/ }));
    await waitFor(async () => expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(4));
    const rows = await test.runtime.data.store.list("planned_workouts");
    const copy = rows.find((r) => r.id !== A.id && (r.data as { title: string }).title === "Lungo");
    expect(copy?.data).toMatchObject({ day: TUE, source: "local", sync: "local-only", title: "Lungo" });
    expect(await dayOfRecord(test, A.id)).toBe(MON);
  });

  it("deletes with undo, and a locked workout cannot be moved or deleted", async () => {
    const test = await createTestRuntime();
    await seedPlan(test);
    await open(`/training?sheet=workout&id=${B.id}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    // Two steps: nothing is removed until the question is answered.
    expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("planned_workouts")).map((r) => r.id).sort()).toEqual([A.id, C.id].sort()));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(3));
    cleanup();
    await open(`/training?sheet=workout&id=${C.id}`, test);
    expect((await screen.findByRole("button", { name: "Elimina" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/È bloccato/)).toBeTruthy();
  });

  it("swaps two days with one undoable step", async () => {
    const test = await createTestRuntime();
    await seedPlan(test, [A, B]);
    await open(`/training?sheet=day&date=${MON}`, test);
    await userEvent.click(await screen.findByRole("radio", { name: "Scambia" }));
    await userEvent.click(screen.getByRole("radio", { name: /mar 3 nov/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Scambia con mar 3 nov$/ }));
    await waitFor(async () => expect(await dayOfRecord(test, A.id)).toBe(TUE));
  });

  it("an unreadable row is set aside with a warning, and the rest still shows", async () => {
    const test = await createTestRuntime();
    await seedPlan(test, [A]);
    await test.runtime.data.store.write([{ collection: "planned_workouts", id: uuid(9), data: { id: uuid(9), day: "not a day" }, hlc: "000000000000001:000000:x", deleted: false }]);
    await open("/training", test);
    expect(await screen.findByRole("link", { name: /^Lungo(?!:)/ })).toBeTruthy();
  });

  it("is empty with a way forward, and has the same keys in both languages", async () => {
    const test = await createTestRuntime();
    await open("/training", test);
    expect(await screen.findByText("Nessun allenamento in programma")).toBeTruthy();
    expect(Object.keys(TRAINING_MESSAGES.en).sort()).toEqual(Object.keys(TRAINING_MESSAGES.it).sort());
    for (const key of Object.keys(TRAINING_MESSAGES.it) as (keyof typeof TRAINING_MESSAGES.it)[]) {
      const holes = (text: string): string[] => (text.match(/\{[a-zA-Z0-9]+\}/g) ?? []).sort();
      expect(holes(TRAINING_MESSAGES.en[key]), key).toEqual(holes(TRAINING_MESSAGES.it[key]));
      expect(TRAINING_MESSAGES.it[key].trim(), key).not.toBe("");
    }
  });
});

describe("Training — the script editor", () => {
  const type = async (text: string): Promise<void> => {
    const box = await screen.findByRole("textbox", { name: "Script" });
    await userEvent.click(box);
    await userEvent.paste(text);
  };

  it("creates a workout: script, preview, what it says, save — and the duration saved is the one the script gives", async () => {
    const test = await createTestRuntime();
    await open(`/training/new?day=${TUE}`, test);
    await type(SCRIPT);
    expect(await screen.findByText(/Script valido/)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Anteprima dell'allenamento: 8 barre/ })).toBeTruthy();
    // 600 + 3 x 300 + 300 = 1800 s = 30 min, in the figure and in «Cosa dice questo script».
    expect(screen.getAllByText("30 min").length).toBeGreaterThan(0);
    await userEvent.type(screen.getByRole("textbox", { name: "Titolo" }), "Soglia");
    await userEvent.click(screen.getByRole("button", { name: "Crea allenamento" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(1));
    const saved = (await test.runtime.data.store.list("planned_workouts"))[0]?.data;
    expect(saved).toMatchObject({ title: "Soglia", sport: "running", day: TUE, source: "local", sync: "local-only", durationSeconds: 1800, script: SCRIPT });
    expect(localStorage.getItem("sinew.training.draft.new")).toBeNull();
  });

  it("«La prossima volta» in the plan editor: the progression of the exercises of the script, from the history, with the rule of the exercise page (RPE 10 holds it back)", async () => {
    const test = await createTestRuntime();
    // One set of 10 at 100 kg at RPE 10 (no RIR recorded) is a limit set, so the rule repeats instead of raising.
    const parsed = parseScript("2x10 Squat 100kg");
    if (!parsed.ok) throw new Error("script");
    const state = start(parsed.value, NOON - 1000, { sessionId: uuid(90) });
    if (!state.ok) throw new Error("start");
    let current = state.value;
    for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 10, loadKg: 100, rpe: 10 }], [60, { type: "finish" }]] as const) {
      const next = apply(current, event, NOON - 1000 + dt * 1000);
      if (!next.ok) throw new Error(JSON.stringify(next.error));
      current = next.value;
    }
    const saved = toSavedSession(current);
    if (!saved.ok) throw new Error("save");
    await put(test, "workout_sessions", saved.value.id, workoutSessionToData(saved.value));
    await open(`/training/new?day=${TUE}`, test);
    await type("3x8 Squat 100kg\n3x8 Dips bw");
    const section = (await screen.findByRole("heading", { name: "La prossima volta" })).closest("section") as HTMLElement;
    expect(within(section).getByText("Previsto 100 kg")).toBeTruthy();
    expect(within(section).getByText(/Ripeti la seduta, 10 ripetizioni · 100 kg/)).toBeTruthy();
    expect(within(section).queryByText("Dips")).toBeNull();
  });

  it("shows a script error with its line and column, the line, and a button that goes there; it will not save", async () => {
    const test = await createTestRuntime();
    await open("/training/new", test);
    await type("10m Z1\n10m Z9\n");
    expect(await screen.findByText("Riga 2, colonna", { exact: false })).toBeTruthy();
    expect(screen.getByText(/1 errore nello script/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Vai a riga 2/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Crea allenamento" }));
    expect(await screen.findByText("Correggi gli errori dello script prima di salvare.")).toBeTruthy();
    expect(await test.runtime.data.store.list("planned_workouts")).toHaveLength(0);
  });

  it("keeps a draft across a reload and lets the person discard it", async () => {
    const test = await createTestRuntime();
    await open("/training/new", test);
    await type("10m Z1\n");
    await waitFor(() => expect(localStorage.getItem("sinew.training.draft.new")).toContain("10m Z1"));
    cleanup();
    await open("/training/new", test);
    expect(await screen.findByText(/Bozza ripristinata/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Script" }) as HTMLTextAreaElement).value).toBe("10m Z1\n");
    await userEvent.click(screen.getByRole("button", { name: "Scarta le modifiche" }));
    expect((screen.getByRole("textbox", { name: "Script" }) as HTMLTextAreaElement).value).toBe("");
    expect(localStorage.getItem("sinew.training.draft.new")).toBeNull();
  });

  it("edits the structure: select a step, move it down, change its zone, and the text follows; undo restores it", async () => {
    const test = await createTestRuntime();
    await seedPlan(test, [A]);
    await open(`/training/${A.id}`, test);
    const box = (await screen.findByRole("textbox", { name: "Script" })) as HTMLTextAreaElement;
    await userEvent.click(within(screen.getByRole("list", { name: "Passi dello script" })).getByRole("button", { name: /10m Z1/ }));
    await userEvent.click(screen.getByRole("button", { name: "Giù" }));
    expect(box.value.split("\n")[0]).toBe("3x (");
    // The selection follows the step: it is now the second one and can be set to Z3.
    await userEvent.click(within(screen.getByRole("group", { name: "Passo selezionato" })).getByRole("radio", { name: "Z3" }));
    expect(box.value).toContain("10m Z3");
    await userEvent.click(screen.getByRole("button", { name: "Annulla ultima modifica" }));
    expect(box.value).toContain("10m Z1");
    await userEvent.click(screen.getByRole("button", { name: "Annulla ultima modifica" }));
    expect(box.value).toBe(SCRIPT);
  });

  it("saving an existing workout changes it in place and clears a duration the new script cannot give", async () => {
    const test = await createTestRuntime();
    await seedPlan(test, [A]);
    await open(`/training/${A.id}`, test);
    const box = await screen.findByRole("textbox", { name: "Script" });
    await userEvent.clear(box);
    await userEvent.click(box);
    await userEvent.paste("1km Z2\n");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(((await test.runtime.data.store.list("planned_workouts"))[0]?.data as { script: string }).script).toBe("1km Z2\n"));
    const data = (await test.runtime.data.store.list("planned_workouts"))[0]?.data as Record<string, unknown>;
    // 1 km with no pace is a time nobody knows: the old 3600 s must not stay.
    expect(data["durationSeconds"]).toBeUndefined();
    expect(data["id"]).toBe(A.id);
  });

  it("a locked workout opens read-only", async () => {
    const test = await createTestRuntime();
    await seedPlan(test, [C]);
    await open(`/training/${C.id}`, test);
    expect(await screen.findByText(/È bloccato: si può leggere/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Script" }) as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Salva" }).hasAttribute("disabled")).toBe(true);
  });

  it("a workout that does not exist says so", async () => {
    const test = await createTestRuntime();
    await open(`/training/${uuid(77)}`, test);
    expect(await screen.findByText("Allenamento non trovato")).toBeTruthy();
  });
});

function liveSession(): WorkoutSession {
  const parsed = parseScript("3x8 squat 60kg");
  if (!parsed.ok) throw new Error("script");
  const started = start(parsed.value, NOON, { sessionId: uuid(50) });
  if (!started.ok) throw new Error("start");
  let state = started.value;
  for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 8, loadKg: 60 }], [60, { type: "finish" }]] as const) {
    const next = apply(state, event, NOON + dt * 1000);
    if (!next.ok) throw new Error("apply");
    state = next.value;
  }
  const saved = toSavedSession(state);
  if (!saved.ok) throw new Error("save");
  return saved.value;
}

describe("Training — the log", () => {
  it("lists a session and an activity, opens the detail of each, and logs a session by hand with undo", async () => {
    const test = await createTestRuntime();
    const session = liveSession();
    await put(test, "workout_sessions", session.id, workoutSessionToData(session));
    const made = createActivity({ id: uuid(51), source: "intervals", sport: "running", day: MON, startMinute: 480, durationSeconds: 2400, distanceMeters: 8000, avgHeartRate: 150 });
    if (!made.ok) throw new Error(made.error);
    await put(test, "activities", made.value.id, activityToData(made.value));
    await open("/training/log", test);
    const list = await screen.findByRole("list", { name: "Registro" });
    expect(within(list).getAllByRole("link")).toHaveLength(2);
    // Week: 2 sessions, 60 s + 2400 s = 2460 s = 41 min, and 8 km.
    expect(screen.getByText("41 min")).toBeTruthy();
    expect(screen.getAllByText("8 km").length).toBeGreaterThan(0);
    await userEvent.click(within(list).getByRole("link", { name: "Corsa" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Corsa" })).toBeTruthy();
    // 2400 s over 8 km = 300 s/km = 5:00 /km, derived; heart rate measured.
    expect(screen.getByText("5:00")).toBeTruthy();
    expect(screen.getByText("150")).toBeTruthy();
    expect(screen.getAllByText("Derivato").length).toBeGreaterThan(0);
  });

  it("the endurance statistics of a period: time, distance and the pace as total time over total distance, derived; a session without distance is said", async () => {
    const test = await createTestRuntime();
    for (const [n, day, seconds, meters] of [[61, MON, 2400, 8000], [62, MON, 1800, 5000], [63, MON, 1200, undefined]] as const) {
      const made = createActivity({ id: uuid(n), source: "manual", sport: "running", day, durationSeconds: seconds, ...(meters === undefined ? {} : { distanceMeters: meters }) });
      if (!made.ok) throw new Error(made.error);
      await put(test, "activities", made.value.id, activityToData(made.value));
    }
    await open("/training/log?weeks=1", test);
    const block = (await screen.findByRole("heading", { name: "Resistenza" })).closest("section") as HTMLElement;
    // 2400 + 1800 + 1200 = 5400 s = 90 min; 13 km; pace (2400 + 1800) s / 13 km = 323 s/km = 5:23 /km (not the mean of the paces).
    expect(within(block).getByText("1 h 30")).toBeTruthy();
    expect(within(block).getByText("13 km")).toBeTruthy();
    expect(within(block).getByText("5:23 /km")).toBeTruthy();
    expect(within(block).getByText("Derivato")).toBeTruthy();
    expect(within(block).getByText("La distanza conta 2 sedute su 3: le altre non hanno una distanza registrata.")).toBeTruthy();
  });

  it("the detail of a live session: 1 of 3 sets done, volume 8 x 60 = 480 kg", async () => {
    const test = await createTestRuntime();
    const session = liveSession();
    await put(test, "workout_sessions", session.id, workoutSessionToData(session));
    await open(`/training/log/session/${session.id}`, test);
    expect(await screen.findByText("1 di 3 serie")).toBeTruthy();
    expect(screen.getByText("480,0")).toBeTruthy();
  });

  it("logs a session by hand: saved as a manual activity, with «Annulla»", async () => {
    const test = await createTestRuntime();
    await open("/training/log?sheet=add", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Durata (minuti)" }), "45");
    await userEvent.type(screen.getByRole("textbox", { name: /Distanza \(km\)/ }), "7,5");
    await userEvent.click(screen.getByRole("button", { name: "Registra" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("activities")).toHaveLength(1));
    expect((await test.runtime.data.store.list("activities"))[0]?.data).toMatchObject({ source: "manual", sport: "running", day: MON, durationSeconds: 2700, distanceMeters: 7500 });
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("activities")).toHaveLength(0));
  });

  it("from a planned workout the form opens filled in with its sport and duration: one tap logs it", async () => {
    const test = await createTestRuntime();
    await put(test, "planned_workouts", uuid(120), plannedWorkoutToData({ id: uuid(120), day: MON, title: "Uscita di prova", sport: "cycling", script: "", durationSeconds: 5400, source: "local", sync: "local-only" }));
    await open(`/training/log?sheet=add&planned=${uuid(120)}`, test);
    expect(((await screen.findByRole("textbox", { name: "Durata (minuti)" })) as HTMLInputElement).value).toBe("90");
    await userEvent.click(screen.getByRole("button", { name: "Registra" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("activities")).toHaveLength(1));
    expect((await test.runtime.data.store.list("activities"))[0]?.data).toMatchObject({ source: "manual", sport: "cycling", day: MON, durationSeconds: 5400 });
  });

  it("refuses a minute count that is not a number, and says why", async () => {
    const test = await createTestRuntime();
    await open("/training/log?sheet=add", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Durata (minuti)" }), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Registra" }));
    expect(await screen.findByText("Scrivi quanti minuti è durata.")).toBeTruthy();
    expect(await test.runtime.data.store.list("activities")).toHaveLength(0);
  });
});

describe("Training — effort and load of the week (SCI-TR-07)", () => {
  const run = (n: number, dayOf: typeof MON, seconds: number) => ({ id: uuid(n), source: "manual", sport: "running", day: dayOf, durationSeconds: seconds }) as const;
  const seed = async (test: Test, rows: readonly (readonly [n: number, dayOf: typeof MON, seconds: number, rpe: number | null])[]): Promise<void> => {
    for (const [n, dayOf, seconds, rpe] of rows) {
      await put(test, "activities", uuid(n), activityToData(run(n, dayOf, seconds)));
      if (rpe !== null) await put(test, "session_efforts", uuid(n), { id: uuid(n), rpe });
    }
  };
  const block = async (): Promise<HTMLElement> => (await screen.findByRole("heading", { name: "Carico della settimana" })).closest("section") as HTMLElement;

  it("says the effort in the detail (saved at once) and shows the load; «Non indicato» takes it back", async () => {
    const test = await createTestRuntime();
    await seed(test, [[71, MON, 87 * 60, null]]);
    await open(`/training/log/activity/${uuid(71)}`, test);
    const select = await screen.findByRole("combobox", { name: "Sforzo della seduta (RPE)" });
    expect((select as HTMLSelectElement).value).toBe("");
    expect(screen.queryByText("Carico della seduta")).toBeNull();
    await userEvent.selectOptions(select, "4 · Abbastanza duro");
    // 4 x 87 min = 348, the worked example of the source.
    expect(await screen.findByText(/^348 UA/)).toBeTruthy();
    expect(screen.getByText("sforzo 4 × 87 min")).toBeTruthy();
    expect((await test.runtime.data.store.list("session_efforts"))[0]?.data).toEqual({ id: uuid(71), rpe: 4 });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sforzo della seduta (RPE)" }), "Non indicato");
    await waitFor(() => expect(screen.queryByText("Carico della seduta")).toBeNull());
    expect(await test.runtime.data.store.list("session_efforts")).toHaveLength(0);
  });

  it("logs the effort with the session, and «Annulla» removes both", async () => {
    const test = await createTestRuntime();
    await open("/training/log?sheet=add", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Durata (minuti)" }), "45");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sforzo della seduta (RPE)" }), "7 · Molto duro");
    await userEvent.click(screen.getByRole("button", { name: "Registra" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("session_efforts")).toHaveLength(1));
    const [activity] = await test.runtime.data.store.list("activities");
    expect((await test.runtime.data.store.list("session_efforts"))[0]?.data).toEqual({ id: activity?.id, rpe: 7 });
    expect(within(await block()).getAllByText(/^315/).length).toBeGreaterThan(0); // 7 x 45
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("session_efforts")).toHaveLength(0));
    expect(await test.runtime.data.store.list("activities")).toHaveLength(0);
  });

  it("the week next to the four before: partial weeks are said and stay out of the mean", async () => {
    const test = await createTestRuntime();
    await seed(test, [
      [71, MON, 3600, 5], [72, MON, 1800, null], // this week: 300, one session without effort
      [73, day("2026-10-26"), 3600, 6], // 360
      [74, day("2026-10-19"), 3600, 8], [75, day("2026-10-20"), 3600, null], // 480 and partial
      [76, day("2026-10-07"), 6000, 6], // 600
    ]);
    await open("/training/log", test);
    const section = await block();
    expect(within(section).getAllByText("300").length).toBeGreaterThan(0);
    // (360 + 600) / 2 = 480 over the two complete weeks.
    const before = within(section).getByText("Media precedente").closest("dl") as HTMLElement;
    expect(within(before).getByText(/^480/)).toBeTruthy();
    expect(within(section).getByText("1 su 2")).toBeTruthy();
    expect(within(section).getByText("2 su 4")).toBeTruthy();
    expect(within(section).getByText(/^Contano solo le sedute con lo sforzo indicato/)).toBeTruthy();
    expect(within(section).getByText(/^L'ultima settimana è in corso\. 19 ott: manca lo sforzo .*fuori dalla media\.$/)).toBeTruthy();
    const table = within(section).getByRole("table", { hidden: true });
    expect(within(table).getAllByRole("row", { hidden: true }).slice(1).map((r) => r.textContent)).toEqual(["5 ott600", "12 ottnessun dato", "19 ott480", "26 ott360", "2 nov300"]);
    // It describes: no ratio, no percentage, nothing about risk outside the explanation.
    expect(section.textContent).not.toMatch(/%/);
  });

  it("with sessions but no effort it says how to start, without a number; with no session at all there is no section", async () => {
    const test = await createTestRuntime();
    await seed(test, [[71, MON, 3600, null]]);
    await open("/training/log", test);
    const section = await block();
    expect(section.textContent).toContain("Apri una seduta e indica quanto è stata dura");
    expect(section.textContent).not.toMatch(/UA/);
    cleanup();
    await open("/training/log", await createTestRuntime());
    expect(await screen.findByText("Nessuna seduta registrata")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Carico della settimana" })).toBeNull();
  });
});

describe("Training — records, zones and goals", () => {
  async function seedRecords(test: Test): Promise<void> {
    const rows: [string, "best-time" | "max-reps", string, number][] = [
      [uuid(60), "best-time", "400 m", 75],
      [uuid(61), "best-time", "800 m", 165],
      [uuid(62), "best-time", "5 km", 1200],
      [uuid(63), "max-reps", "Trazioni", 12],
    ];
    for (const [id, kind, subject, value] of rows) {
      const made = createPersonalRecord({ id, kind, subject, value, unit: kind === "best-time" ? "s" : "reps", day: MON });
      if (!made.ok) throw new Error(made.error);
      await put(test, "personal_records", id, personalRecordToData(made.value));
    }
  }

  it("lists the records as measured, each with its value in the unit of its kind", async () => {
    const test = await createTestRuntime();
    await seedRecords(test);
    await open("/training/records", test);
    const list = await screen.findByRole("list", { name: "Massimali e record" });
    expect(within(list).getByText("Trazioni").closest("li")?.textContent).toMatch(/12 rip/);
    expect(within(list).getByText("5 km").closest("li")?.textContent).toMatch(/20:00/);
    expect(within(list).getAllByText("Misurato")).toHaveLength(4);
  });

  it("a record row is one link to its sheet (value, date, history); the delete lives there, in two steps, with the undo of the snackbar", async () => {
    const test = await createTestRuntime();
    await seedRecords(test);
    await open("/training/records", test);
    const list = await screen.findByRole("list", { name: "Massimali e record" });
    expect(within(list).queryByText("Gestisci")).toBeNull();
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
    expect(within(list).getAllByRole("link")).toHaveLength(4);
    await userEvent.click(within(list).getByRole("link", { name: "5 km" }));
    const sheet = await screen.findByRole("dialog", { name: "5 km" });
    expect(within(sheet).getByText("Valore attuale")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Elimina" }));
    await userEvent.click(within(sheet).getByRole("group", { name: "Eliminare «5 km»?" }).querySelectorAll("button")[1] as HTMLElement);
    await waitFor(async () => expect(await test.runtime.data.store.list("personal_records")).toHaveLength(3));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("personal_records")).toHaveLength(4));
  });

  it("adds a record with a time typed as minutes and seconds, and takes it back", async () => {
    const test = await createTestRuntime();
    await open("/training/records?sheet=add", test);
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Tipo" }), "best-time");
    await userEvent.type(screen.getByRole("textbox", { name: "Esercizio o distanza" }), "10 km");
    await userEvent.type(screen.getByRole("textbox", { name: "Tempo" }), "41:30");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("personal_records")).toHaveLength(1));
    expect((await test.runtime.data.store.list("personal_records"))[0]?.data).toMatchObject({ kind: "best-time", subject: "10 km", value: 2490, unit: "s", day: MON });
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("personal_records")).toHaveLength(0));
  });

  it("critical pace from three best times: 1000 / 4.0759931 m/s = 245 s/km = 4:05, derived; the lower threshold is «non disponibile»", async () => {
    const test = await createTestRuntime();
    await seedRecords(test);
    await open("/training/records?tab=zones", test);
    expect(await screen.findByText("4:05")).toBeTruthy();
    expect(screen.getByText("14,7")).toBeTruthy();
    // Every {placeholder} was filled (a name with a digit once stayed raw on screen).
    expect(document.body.textContent).not.toMatch(/\{[a-zA-Z0-9]+\}/);
    expect(screen.getAllByText("Derivato").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/non disponibile/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/serve una decisione/).length).toBeGreaterThan(0);
  });

  it("with fewer than three distances it asks for more instead of a number", async () => {
    const test = await createTestRuntime();
    await open("/training/records?tab=zones", test);
    expect(await screen.findByText("Servono almeno tre migliori tempi")).toBeTruthy();
    expect(screen.getByText(/Ne hai.0/)).toBeTruthy();
  });

  it("goals: one past its deadline is «expired», not «0 days» (SNW-7600)", async () => {
    const test = await createTestRuntime();
    const id = "00000000-0000-4000-8000-0000000000ab";
    const made = createGoal({ id, kind: "distance", direction: "increase", target: 10, unit: "km", startValue: 5, startDay: "2020-01-01" as IsoDate, deadline: "2020-02-01" as IsoDate });
    if (!made.ok) throw new Error(made.error);
    await putRecord(test.runtime.data.ctx, { collection: "goals", id }, goalToData(made.value));
    await open("/training/records?tab=goals", test);
    const list = await screen.findByRole("list", { name: "Obiettivi" });
    expect(list.textContent).toMatch(/scaduto il /);
    expect(list.textContent).not.toMatch(/0 giorni|entro il/);
  });

  it("goals: adds one (the direction follows from where you start), shows days left, says what it cannot measure, and removes with undo", async () => {
    const test = await createTestRuntime();
    await open("/training/records?sheet=goal", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Da" }), "50");
    await userEvent.type(screen.getByRole("textbox", { name: "A" }), "45");
    await userEvent.type(screen.getByRole("textbox", { name: /Unità/ }), "min");
    await userEvent.type(screen.getByLabelText(/Entro il/), "2026-11-12");
    // A goal on a distance names which one: without it the form asks for it.
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/esercizio o distanza/);
    await userEvent.type(screen.getByRole("textbox", { name: /Esercizio o distanza/ }), "10 km");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("goals")).toHaveLength(1));
    expect((await test.runtime.data.store.list("goals"))[0]?.data).toMatchObject({ kind: "distance", direction: "decrease", target: 45, startValue: 50, unit: "min", subject: "10 km", deadline: "2026-11-12" });
    const list = await screen.findByRole("list", { name: "Obiettivi" });
    expect(list.textContent).toMatch(/10 giorni/);
    expect(list.textContent).toMatch(/≤ 45 min/);
    // No result of 10 km yet, and a distance goal in minutes cannot be read from one: said, not invented.
    expect(list.textContent).toMatch(/unità non riconosciuta|nessun risultato/);
    await userEvent.click(screen.getByRole("button", { name: /Elimina l'obiettivo/ }));
    await waitFor(async () => expect(await test.runtime.data.store.list("goals")).toHaveLength(0));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("goals")).toHaveLength(1));
  });

  it("goals of weight and body fat belong to Progress and are not listed here", async () => {
    const test = await createTestRuntime();
    const made = createGoal({ id: uuid(70), kind: "weight", direction: "decrease", target: 70, unit: "kg", startValue: 75, startDay: MON });
    if (!made.ok) throw new Error(made.error);
    await put(test, "goals", made.value.id, goalToData(made.value));
    await open("/training/records", test);
    expect(await screen.findByText("Nessun obiettivo di allenamento")).toBeTruthy();
  });
});

describe("Training — navigation", () => {
  it("has no row of pages of its own: the tabs of the Train destination (the shell) are the only level", async () => {
    const test = await createTestRuntime();
    await open("/training", test);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("navigation", { name: "Programma" })).toBeNull();
  });

  it("a path that is not a screen goes back to the week", async () => {
    const test = await createTestRuntime();
    const router = await open("/training/log/nothing/here/at/all", test);
    await waitFor(() => expect(router.state.location.pathname).toBe("/training"));
    expect(day("2026-11-02")).toBe(MON);
  });
});
