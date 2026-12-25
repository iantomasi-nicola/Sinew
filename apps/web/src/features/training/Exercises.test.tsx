import { workoutSessionToData } from "@sinew/data";
import { parseScript, type WorkoutSession } from "@sinew/domain";
import { apply, start, toSavedSession } from "@sinew/domain/live-workout";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function session(n: number, script: string, reps: number, loadKg: number): WorkoutSession {
  const parsed = parseScript(script);
  if (!parsed.ok) throw new Error("script");
  const started = start(parsed.value, NOON - n * 1000, { sessionId: uuid(60 + n) });
  if (!started.ok) throw new Error("start");
  let state = started.value;
  for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps, loadKg }], [60, { type: "finish" }]] as const) {
    const next = apply(state, event, NOON - n * 1000 + dt * 1000);
    if (!next.ok) throw new Error("apply");
    state = next.value;
  }
  const saved = toSavedSession(state);
  if (!saved.ok) throw new Error("save");
  return saved.value;
}

describe("Training — exercises", () => {
  it("lists the exercises done, opens one with its bests and a progression suggestion, and the rule comes from the URL", async () => {
    const test = await createTestRuntime();
    const s = session(1, "2x10 Squat 100kg", 10, 100);
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    await open("/training/exercises", test);
    const link = await screen.findByRole("link", { name: "Squat" });
    expect(link.getAttribute("href")).toBe("/training/exercises/squat");
    await userEvent.click(link);
    expect(await screen.findByText("Carico più alto")).toBeTruthy();
    expect(await screen.findByText(/Sali da 100 a 102 kg/)).toBeTruthy();
  });

  it("an unknown exercise says so; a bad rule says so instead of guessing", async () => {
    const test = await createTestRuntime();
    const s = session(1, "2x10 Squat 100kg", 10, 100);
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    await open("/training/exercises/nothing", test);
    expect((await screen.findAllByText("Esercizio non trovato")).length).toBeGreaterThan(0);
    cleanup();
    await open("/training/exercises/squat?min=9&max=3", test);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("the strength totals of the log follow the chosen period (?weeks=)", async () => {
    const test = await createTestRuntime();
    const s = session(1, "2x10 Squat 100kg", 10, 100);
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    await open("/training/log?weeks=12", test);
    const group = await screen.findByRole("radiogroup", { name: "Periodo in settimane" });
    await waitFor(() => expect((within(group).getByRole("radio", { name: "12" }) as HTMLInputElement).checked).toBe(true));
    // The unit is written, not only in the group's hidden name: «1 2 4 6 12» alone did not say weeks.
    expect(screen.getByText("Periodo in settimane")).toBeTruthy();
    expect(screen.getByText("1000")).toBeTruthy();
  });
});

describe("Training — custom exercises", () => {
  it("adds one from the library, lists it as never done, keeps it after a reload and edits and deletes it", async () => {
    const test = await createTestRuntime();
    await open("/training/exercises?edit=new", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "Ring row");
    await userEvent.click(screen.getByRole("button", { name: "Anelli" }));
    await userEvent.click(screen.getByRole("button", { name: "Schiena" }));
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    const link = await screen.findByRole("link", { name: "Ring row" });
    expect(link.getAttribute("href")).toBe("/training/exercises/ring%20row");
    expect(screen.getByText("Mai fatto")).toBeTruthy();
    const stored = await test.store.list("custom_exercises");
    expect(stored).toHaveLength(1);
    cleanup();
    await open("/training/exercises/ring%20row", test);
    expect(await screen.findByText("Anelli")).toBeTruthy();
    expect(screen.getByText("Schiena")).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Modifica esercizio" }));
    await userEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    await userEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect((await test.store.list("custom_exercises")).every((r: { deleted: boolean }) => r.deleted)).toBe(true));
  });

  it("refuses a second exercise with the same name and says why", async () => {
    const test = await createTestRuntime();
    await put(test, "custom_exercises", uuid(80), { id: uuid(80), name: "Dips", muscles: [] });
    await open("/training/exercises?edit=new", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "dips");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("C'è già un esercizio con questo nome.")).toBeTruthy();
  });
});
