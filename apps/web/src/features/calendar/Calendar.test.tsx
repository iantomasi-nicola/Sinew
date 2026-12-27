import { plannedWorkoutToData, planItemToData, weighInToData } from "@sinew/data";
import { createPlanItem, createPlannedWorkout, createWeighIn } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, must, NOON, open, put, qty, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { CALENDAR_MESSAGES } from "./messages";

/* «Today» is Monday 2 Nov 2026. */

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

const WORKOUT = must(createPlannedWorkout({ id: uuid(2), day: day("2026-11-03"), title: "Corsa facile", sport: "running", script: "", source: "local", sync: "local-only" }));
const MEAL = must(createPlanItem({ id: uuid(3), day: day("2026-11-03"), slot: "lunch", ref: { kind: "food", foodId: uuid(9), quantity: qty(100, "g") } }));

const seed = async (test: Test): Promise<void> => {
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
  });

  it("a day in the URL opens its summary with the links to the screens that own the data", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar?day=2026-11-03", test);
    const dialog = await screen.findByRole("dialog", { name: /martedì 3 novembre 2026/ });
    expect(within(dialog).getByRole("link", { name: "Apri il piano del giorno" }).getAttribute("href")).toBe("/meals?date=2026-11-03");
    expect(within(dialog).getByRole("link", { name: "Corsa facile" }).getAttribute("href")).toBe("/training?date=2026-11-03&sheet=workout&id=" + WORKOUT.id);
  });

  it("the arrows move the month; Today comes back", async () => {
    const test = await createTestRuntime();
    await open("/calendar", test);
    await userEvent.click(await screen.findByRole("button", { name: "Mese successivo" }));
    expect(await screen.findByRole("table", { name: "Giorni del mese dicembre 2026" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Oggi" }));
    await waitFor(() => expect(screen.getByRole("table", { name: "Giorni del mese novembre 2026" })).toBeTruthy());
  });

  it("with a day of the grid focused, the arrows and PageDown move between days and months", async () => {
    const test = await createTestRuntime();
    await open("/calendar", test);
    const grid = await screen.findByRole("table", { name: "Giorni del mese novembre 2026" });
    within(grid).getByRole("link", { name: /^lunedì 2 novembre 2026/ }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const dialog = await screen.findByRole("dialog", { name: /martedì 3 novembre 2026/ });
    expect(dialog).toBeTruthy();
    // Back on the grid the focus follows the day, and PageDown goes to the same day of the next month.
    await userEvent.keyboard("{Escape}");
    const again = await screen.findByRole("table", { name: "Giorni del mese novembre 2026" });
    within(again).getByRole("link", { name: /^martedì 3 novembre 2026/ }).focus();
    await userEvent.keyboard("{PageDown}");
    await waitFor(() => expect(screen.getByRole("table", { name: "Giorni del mese dicembre 2026" })).toBeTruthy());
  });

  it("the week view lists seven days", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/calendar?view=week&date=2026-11-03", test);
    const list = await screen.findByRole("list", { name: /Giorni della settimana/ });
    expect(within(list).getAllByRole("link")).toHaveLength(7);
  });

  describe("move or copy from the day sheet", () => {
    const dayOf = async (test: Test, collection: string, id: string): Promise<unknown> => ((await test.runtime.data.store.get({ collection, id }))?.data as { day?: string } | undefined)?.day;

    it("moves the day's workouts after a preview and a tap, and «Annulla» puts them back in one step", async () => {
      const test = await createTestRuntime();
      await seed(test);
      await open("/calendar?day=2026-11-03", test);
      await userEvent.click(await screen.findByRole("link", { name: "Sposta o copia" }));
      const dialog = await screen.findByRole("dialog", { name: /Sposta o copia/ });
      expect(within(dialog).getByRole("button", { name: "Scegli un giorno" }).hasAttribute("disabled")).toBe(true);
      await userEvent.click(within(dialog).getByRole("radio", { name: /mercoledì 4 novembre 2026/ }));
      expect(within(dialog).getByText(/Sposta 1 allenamento da 3 nov a 4 nov\./)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Sposta al 4 nov" }));
      expect(await screen.findByText(/Spostato: 1 allenamento al 4 nov\./)).toBeTruthy();
      await waitFor(async () => expect(await dayOf(test, "planned_workouts", WORKOUT.id)).toBe("2026-11-04"));
      expect(await dayOf(test, "plan_items", MEAL.id)).toBe("2026-11-03");
      await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
      await waitFor(async () => expect(await dayOf(test, "planned_workouts", WORKOUT.id)).toBe("2026-11-03"));
      expect(await screen.findByText(/Annullato/)).toBeTruthy();
    });

    it("copies the day's meals: the original stays, a new one appears on the other day, and Annulla removes only the copy", async () => {
      const test = await createTestRuntime();
      await seed(test);
      await open("/calendar?day=2026-11-03&act=shift", test);
      const dialog = await screen.findByRole("dialog", { name: /Sposta o copia/ });
      await userEvent.click(within(dialog).getByRole("radio", { name: "Pasti" }));
      await userEvent.click(within(dialog).getByRole("radio", { name: "Copia" }));
      await userEvent.click(within(dialog).getByRole("radio", { name: /giovedì 5 novembre 2026/ }));
      expect(within(dialog).getByText(/Copia 1 pasto da 3 nov a 5 nov: gli originali restano dove sono\./)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Copia sul 5 nov" }));
      await screen.findByText(/Copiato: 1 pasto sul 5 nov\./);
      const rows = async () => (await test.runtime.data.store.list("plan_items")).filter((r) => !r.deleted).map((r) => (r.data as { day: string }).day).sort();
      await waitFor(async () => expect(await rows()).toEqual(["2026-11-03", "2026-11-05"]));
      await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
      await waitFor(async () => expect(await rows()).toEqual(["2026-11-03"]));
    });

    it("moving to the same day is not offered: that day is disabled in the strip", async () => {
      const test = await createTestRuntime();
      await seed(test);
      await open("/calendar?day=2026-11-03&act=shift", test);
      const dialog = await screen.findByRole("dialog", { name: /Sposta o copia/ });
      expect(within(dialog).getByRole("radio", { name: /martedì 3 novembre 2026/ }).hasAttribute("disabled")).toBe(true);
    });
  });

  describe("check-in marks", () => {
    it("a day with a weigh-in says «check-in fatto»; a recent day without one offers to add it, on that day", async () => {
      const test = await createTestRuntime();
      const weighIn = must(createWeighIn({ id: uuid(20), day: day("2026-11-01"), weightKg: 80, source: "manual" }));
      await put(test, "weigh_ins", weighIn.id, weighInToData(weighIn));
      await open("/calendar?day=2026-11-01", test);
      expect(await screen.findByRole("link", { name: "domenica 1 novembre 2026: check-in fatto" })).toBeTruthy();
      const done = await screen.findByRole("dialog", { name: /domenica 1 novembre 2026/ });
      expect(within(done).getByText(/Fatto: c'è una pesata/)).toBeTruthy();
      cleanup();
      await open("/calendar?day=2026-11-02", test);
      const due = await screen.findByRole("dialog", { name: /lunedì 2 novembre 2026/ });
      expect(within(due).getByRole("link", { name: "Aggiungi il check-in" }).getAttribute("href")).toBe("/checkin?date=2026-11-02");
    });

    it("an old day is history, not a reminder", async () => {
      const test = await createTestRuntime();
      await open("/calendar?day=2026-10-20", test);
      const dialog = await screen.findByRole("dialog", { name: /20 ottobre 2026/ });
      expect(within(dialog).queryByRole("link", { name: "Aggiungi il check-in" })).toBeNull();
    });
  });
});
