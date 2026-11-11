import { plannedWorkoutToData, planItemToData, raceGoalToData } from "@sinew/data";
import { createPlanItem, createPlannedWorkout, createRaceGoal } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, must, NOON, open, put, qty, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { CALENDAR_MESSAGES } from "./messages";

/* «Today» is Monday 2 Nov 2026. The race is on Sunday 29 Nov. */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Test = Awaited<ReturnType<typeof createTestRuntime>>;

const RACE = must(createRaceGoal({ id: uuid(1), name: "Sotto Zero", day: day("2026-11-29"), distanceMeters: 10000 }));
const WORKOUT = must(createPlannedWorkout({ id: uuid(2), day: day("2026-11-03"), title: "Corsa facile", sport: "running", script: "", source: "local", sync: "local-only" }));
const MEAL = must(createPlanItem({ id: uuid(3), day: day("2026-11-03"), slot: "lunch", ref: { kind: "food", foodId: uuid(9), quantity: qty(100, "g") } }));

const seed = async (test: Test): Promise<void> => {
  await put(test, "race_goals", RACE.id, raceGoalToData(RACE));
  await put(test, "planned_workouts", WORKOUT.id, plannedWorkoutToData(WORKOUT));
  await put(test, "plan_items", MEAL.id, planItemToData(MEAL));
};

describe("Calendar", () => {
  it("an empty calendar says so, and still shows the month with its words for every day", async () => {
    const test = await createTestRuntime();
    await open("/calendar", test);
    expect(await screen.findByText(CALENDAR_MESSAGES.it["empty"])).toBeTruthy();
    const grid = screen.getByRole("table", { name: "Giorni del mese novembre 2026" });
    expect(within(grid).getByRole("link", { name: /^lunedì 2 novembre 2026: niente in programma$/ }).getAttribute("aria-current")).toBe("date");
  });

  it("names what each day holds in words, not only by shape", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar", test);
    expect(await screen.findByRole("link", { name: "martedì 3 novembre 2026: 1 pasto pianificato, allenamento pianificato" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "domenica 29 novembre 2026: gara Sotto Zero" })).toBeTruthy();
  });

  it("a day in the URL opens its summary with the links to the screens that own the data", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar?day=2026-11-03", test);
    const dialog = await screen.findByRole("dialog", { name: /martedì 3 novembre 2026/ });
    expect(within(dialog).getByRole("link", { name: "Apri il piano del giorno" }).getAttribute("href")).toBe("/meals?date=2026-11-03");
    expect(within(dialog).getByRole("link", { name: "Corsa facile" }).getAttribute("href")).toBe("/training?date=2026-11-03&sheet=workout&id=" + WORKOUT.id);
  });

  it("the race day links to the race preparation", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar?day=2026-11-29", test);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("link", { name: "Sotto Zero" }).getAttribute("href")).toBe("/training/race?race=" + RACE.id);
  });

  it("the arrows move the month; Today comes back", async () => {
    const test = await createTestRuntime();
    await open("/calendar", test);
    await userEvent.click(await screen.findByRole("button", { name: "Mese successivo" }));
    expect(await screen.findByRole("table", { name: "Giorni del mese dicembre 2026" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Oggi" }));
    await waitFor(() => expect(screen.getByRole("table", { name: "Giorni del mese novembre 2026" })).toBeTruthy());
  });

  it("the week view lists seven days", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar?view=week&date=2026-11-03", test);
    const list = await screen.findByRole("list", { name: /Giorni della settimana/ });
    expect(within(list).getAllByRole("link")).toHaveLength(7);
  });
});
