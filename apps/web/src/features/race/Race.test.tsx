import { activityToData, personalRecordToData, plannedWorkoutToData, raceGoalToData } from "@sinew/data";
import { createActivity, createPersonalRecord, createPlannedWorkout, createRaceGoal } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, must, NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { RACE_MESSAGES } from "./messages";

/* «Today» is Monday 2 Nov 2026. The race is on 29 Nov: 27 days, 3 full weeks. */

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

const RACE = must(createRaceGoal({ id: uuid(1), name: "StraMilano Sotto Zero", day: day("2026-11-29"), distanceMeters: 10000 }));
const seedRace = (test: Test, target?: number) => put(test, "race_goals", RACE.id, raceGoalToData(target === undefined ? RACE : { ...RACE, targetSeconds: target }));
const seedRun = (test: Test, n: number, d: string, meters: number, seconds: number) =>
  put(test, "activities", uuid(n), activityToData(must(createActivity({ id: uuid(n), source: "intervals", sport: "running", day: day(d), durationSeconds: seconds, distanceMeters: meters }))));

describe("Race preparation", () => {
  it("starts empty and invites to add a race", async () => {
    const test = await createTestRuntime();
    await open("/training/race", test);
    expect(await screen.findByText(RACE_MESSAGES.it["empty"])).toBeTruthy();
  });

  it("creates a race from the form: it is stored and the countdown shows 27 days, 3 weeks", async () => {
    const test = await createTestRuntime();
    await open("/training/race?sheet=add", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "StraMilano Sotto Zero");
    await userEvent.type(screen.getByLabelText("Data"), "2026-11-29");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("27 giorni")).toBeTruthy();
    expect(screen.getByText("3 settimane intere")).toBeTruthy();
    const rows = await test.runtime.data.store.list("race_goals");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({ name: "StraMilano Sotto Zero", day: "2026-11-29", distanceMeters: 10000 });
  });

  it("refuses a wrong target time with a message and stores nothing", async () => {
    const test = await createTestRuntime();
    await open("/training/race?sheet=add", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "Gara");
    await userEvent.type(screen.getByLabelText("Data"), "2026-11-29");
    await userEvent.type(screen.getByLabelText(/Tempo obiettivo/), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect((await screen.findByRole("alert")).textContent).toBe(RACE_MESSAGES.it["f.badTarget"]);
    expect(await test.runtime.data.store.list("race_goals")).toHaveLength(0);
  });

  it("forecasts from a 5 km in 21:30 (1290 s): 45:08 between 44:50 and 45:27, estimated, with the effort listed", async () => {
    const test = await createTestRuntime();
    await seedRace(test);
    await seedRun(test, 10, "2026-10-30", 5000, 1290);
    await open("/training/race", test);
    // Hand computation: 1290 * 2^1.07 = 2708.3 s; 2^1.06 -> 2689.6 s; 2^1.08 -> 2727.1 s.
    // The forecast heads the page; the last kilometre of the even table repeats it as its running total.
    expect((await screen.findAllByText("45:08"))[0]).toBeTruthy();
    expect(screen.getByText(/Tra 44:50 e 45:27/)).toBeTruthy();
    expect(screen.getByText("Stimato")).toBeTruthy();
    expect(screen.getByText(/SCI-TR-03/)).toBeTruthy();
    expect(screen.getByText(/prudente/)).toBeTruthy();
  });

  it("uses a recorded 5 km test and says it is a recorded time", async () => {
    const test = await createTestRuntime();
    await seedRace(test);
    await put(test, "personal_records", uuid(20), personalRecordToData(must(createPersonalRecord({ id: uuid(20), kind: "best-time", subject: "5 km", value: 1260, unit: "s", day: day("2026-10-28") }))));
    await open("/training/race", test);
    // 1260 * 2^1.07 = 2645.3 s = 44:05.
    expect((await screen.findAllByText("44:05"))[0]).toBeTruthy();
  });

  it("gives NO number without a recent effort and asks for a test", async () => {
    const test = await createTestRuntime();
    await seedRace(test);
    await seedRun(test, 10, "2026-08-01", 5000, 1290); // too old
    await seedRun(test, 11, "2026-10-30", 1500, 420); // too short
    await open("/training/race", test);
    expect(await screen.findByText(RACE_MESSAGES.it["fc.none"])).toBeTruthy();
    expect(screen.queryByText("45:08")).toBeNull();
    expect(screen.getByRole("link", { name: RACE_MESSAGES.it["fc.recordTest"] }).getAttribute("href")).toBe("/training/records?sheet=add");
  });

  it("builds the pace table from the target: 45:00 over 10 km is 4:30 /km, negative split 4:35 then 4:25", async () => {
    const test = await createTestRuntime();
    await seedRace(test, 2700);
    await open("/training/race", test);
    const list = await screen.findByRole("list", { name: "Passi e frazioni" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(within(list).getByText("45:00")).toBeTruthy();
    expect(within(list).queryByText("4:30 /km")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Negative split" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Passi e frazioni" })).getAllByText("4:35 /km")).toHaveLength(5));
    expect(within(screen.getByRole("list", { name: "Passi e frazioni" })).getAllByText("4:25 /km")).toHaveLength(5);
  });

  it("counts what the plan still holds until the race, with an unknown duration kept apart", async () => {
    const test = await createTestRuntime();
    await seedRace(test);
    const w = (n: number, d: string, sport: string, durationSeconds?: number) =>
      put(test, "planned_workouts", uuid(n), plannedWorkoutToData(must(createPlannedWorkout({ id: uuid(n), day: day(d), title: `W${String(n)}`, sport, script: "", source: "local", sync: "local-only", ...(durationSeconds === undefined ? {} : { durationSeconds }) }))));
    await w(30, "2026-11-03", "running", 3000);
    await w(31, "2026-11-10", "strength");
    await w(32, "2026-11-30", "running", 600);
    await open("/training/race", test);
    expect(await screen.findByText("Allenamenti da oggi alla gara: 2, di cui 1 di corsa")).toBeTruthy();
    expect(screen.getByText("Tempo previsto: almeno 50 min")).toBeTruthy();
    expect(screen.getByText("1 senza durata dichiarata")).toBeTruthy();
  });

  it("in English", async () => {
    const test = await createTestRuntime();
    await seedRace(test, 2700);
    await open("/training/race", test, "en");
    expect(await screen.findByText("27 days")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Pace and splits" })).toBeTruthy();
  });
});

describe("Race catalog", () => {
  it("has the same keys in both languages", () => {
    expect(Object.keys(RACE_MESSAGES.it).sort()).toEqual(Object.keys(RACE_MESSAGES.en).sort());
  });
});
