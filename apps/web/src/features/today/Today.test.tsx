import { putRecord, supplementToData, activityToData, dailyStepsToData, mealLogToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, plannedWorkoutToData, recurringMealToData, weighInToData } from "@sinew/data";
import { addDays, createMealLogEntry, createRecurringMeal, createSupplement } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ID, MON, NOON, day, ledger, must, open, put, qty, seed, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { connect } from "../icu/test-support";
import { seedFood, seedMeal, seedWeighIn } from "../checkin/test-render";
import { PROFILE_COLLECTION, PROFILE_ID, profileToData } from "../progress/profile";

/*
  Today on the synthetic week of test-support/kitchen.ts (Monday 2 Nov 2026, noon, is «now»). Worked out by hand, every food
  being 100 kcal / 5 P / 10 C / 3 F per 100 g:
    Monday breakfast  2 eggs of 60 g = 120 g                       -> 120 kcal, 6 P, 12 C, 3.6 F
    Monday lunch      the recipe (160 g + 200 g)                   -> 360 kcal, 18 P, 36 C, 10.8 F
    planned           480 kcal, 24 P, 48 C, 14.4 F; limits energy max 400 -> 480 > 420 (400 + 5 %): over by 80
    shopping (7 days) pasta, sauce, eggs to buy (milk covered)     -> 3 items, 1,20 + 1,50 + 1,80 = 4,50 euro
    weight            Fri 30 Oct 81 kg, Sun 1 Nov 80 kg            -> latest 80 (not today), mean 80,5 of 2 weigh-ins
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The meals column is built in place while its data loads (the first section is reused), so wait for its «next meal» before taking a section of it. */
const loaded = async (): Promise<void> => {
  await screen.findByRole("list", { name: "Prossimo pasto" });
};

const sectionOf = async (name: string): Promise<HTMLElement> => (await screen.findByRole("heading", { level: 2, name })).closest("section") as HTMLElement;

async function withWeek(test: TestRuntime): Promise<void> {
  await seed(test);
  await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 400 } });
  for (const [n, on, weightKg] of [[1, "2026-10-30", 81], [2, "2026-11-01", 80]] as const) {
    await put(test, "weigh_ins", uuid(100 + n), weighInToData({ id: uuid(100 + n), day: day(on), weightKg, source: "manual" }));
  }
  await put(test, "planned_workouts", uuid(120), plannedWorkoutToData({ id: uuid(120), day: MON, startTime: "18:00", title: "Lungo di prova", sport: "running", script: "10m Z1\n5m Z4", durationSeconds: 1800, source: "local", sync: "local-only" }));
}

describe("Today", () => {
  it("sets what was EATEN against the limits, apart from the plan: a signed number, a word, and unknown macros stay unknown", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 400 }, protein: { min: 30 } });
    // 500 g of pasta eaten today = 500 kcal and 25 P (100 kcal / 5 P per 100 g), plus 100 free kcal with no macros known.
    await put(test, "meal_log", uuid(330), mealLogToData(must(createMealLogEntry({ id: uuid(330), day: MON, slot: "lunch", ref: { kind: "food", foodId: ID.pasta, quantity: qty(500, "g") } }))));
    await put(test, "meal_log", uuid(331), mealLogToData(must(createMealLogEntry({ id: uuid(331), day: MON, slot: "snack", free: { kcal: 100, protein: null, carbs: null, fat: null, source: "estimated" } }))));
    await open("/", test);
    await loaded();

    const meals = await sectionOf("Alimentazione");
    // 600 kcal eaten against a maximum of 400 (420 with the 5 % tolerance): +200.
    const energy = await within(meals).findByRole("meter", { name: /^Energia: Oltre l'obiettivo di 200 kcal/ });
    expect(energy.getAttribute("aria-valuetext")).toMatch(/600 \/ 400 kcal/);
    // Protein is known for 500 of the 600 kcal (coverage 0.83 >= 0.8): a verdict. 25 g of 30 on a day not over: still to reach.
    expect(within(meals).getByRole("meter", { name: /^Proteine: Mancano 5 g/ })).toBeTruthy();
    // The plan stays a reference line apart from the bars.
    expect(within(meals).getByText(/Pianificato 480 kcal · Sopra i limiti/)).toBeTruthy();
  });

  it("free kcal eaten off the plan count in the eaten energy (also on a day with no plan), unknown macros stay unknown, and the way to log is one link", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [], recipes: [], plan: [] });
    await put(test, "meal_log", uuid(300), mealLogToData(must(createMealLogEntry({ id: uuid(300), day: MON, slot: "snack", free: { kcal: 640, protein: null, carbs: null, fat: null, source: "estimated" } }))));
    await open("/", test);

    // The section appears before its data does: wait for the number, then read the rest from the same section.
    await waitFor(async () => expect((await sectionOf("Alimentazione")).textContent).toMatch(/640\s*kcal/));
    const meals = await sectionOf("Alimentazione");
    // The macros were not given: «–» (unknown), never 0.
    expect(meals.textContent).toMatch(/Proteine\s*–/);
    expect(meals.textContent).not.toMatch(/Proteine\s*0/);
    expect(within(meals).getByRole("link", { name: "Ho mangiato altro" }).getAttribute("href")).toBe("/meals?view=day&sheet=other&slot=lunch");
  });

  it("«I ate something else» opens on the meal of this hour by the person's own meal times (SNW-1101): lunch at 09:00 makes 12:00 a snack", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [], recipes: [], plan: [] });
    await put(test, "meal_log", uuid(300), mealLogToData(must(createMealLogEntry({ id: uuid(300), day: MON, slot: "snack", free: { kcal: 640, protein: null, carbs: null, fat: null, source: "estimated" } }))));
    await put(test, "meal_times", "5e1f0000-0000-4000-8000-000000000007", { b: "05:00", l: "09:00", d: "18:00", bed: "22:00" });
    await open("/", test);
    await waitFor(async () => expect((await sectionOf("Alimentazione")).textContent).toMatch(/640\s*kcal/));
    const meals = await sectionOf("Alimentazione");
    await waitFor(() => expect(within(meals).getByRole("link", { name: "Ho mangiato altro" }).getAttribute("href")).toBe("/meals?view=day&sheet=other&slot=snack"));
  });

  it("lists what was eaten off the plan in a closed section, and «Togli» takes it back (SNW-3106)", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [], recipes: [], plan: [] });
    await put(test, "meal_log", uuid(300), mealLogToData(must(createMealLogEntry({ id: uuid(300), day: MON, slot: "snack", free: { kcal: 640, protein: null, carbs: null, fat: null, source: "estimated" } }))));
    await open("/", test);
    const summary = await screen.findByText("Mangiato fuori piano");
    expect(summary.closest("details")?.open).toBe(false);
    await userEvent.click(summary);
    const row = (await screen.findByText("Kcal libere")).closest("li");
    expect(row?.textContent).toMatch(/640 kcal/);
    await userEvent.click(within(row as HTMLElement).getByRole("button", { name: "Togli dal mangiato: Kcal libere" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("meal_log")).filter((r) => !r.deleted)).toHaveLength(0));
    await waitFor(() => expect(screen.queryByText("Mangiato fuori piano")).toBeNull());
  });

  it("shows planned against the limits, the next meal, the workout, the weight and the shopping, with the numbers worked out by hand", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await open("/", test);
    await loaded();

    const meals = await sectionOf("Alimentazione");
    // Nothing eaten yet: not a zero, a plain «not logged», and the plan is said once.
    await within(meals).findByText(/Pianificato 480 kcal · Sopra i limiti/);
    // Nothing logged yet: said once in words, never four zeros; the bars measure the goal (the plan is only the reference line).
    expect(within(meals).getAllByText("Niente registrato")).toHaveLength(1);
    expect(within(meals).getByRole("meter", { name: /^Energia: Niente registrato/ })).toBeTruthy();

    const next = await sectionOf("Prossimo pasto");
    expect(next.textContent).toMatch(/Colazione/);
    expect(next.textContent).toMatch(/Uova di prova/);
    expect(next.textContent).toMatch(/120 kcal/);

    const workout = await sectionOf("Allenamento");
    expect(within(workout).getByText("Lungo di prova")).toBeTruthy();
    expect(workout.textContent).toMatch(/30 min/);
    expect(within(workout).getByRole("link", { name: "Avvia: Lungo di prova" }).getAttribute("href")).toBe(`/workout?planned=${uuid(120)}`);

    const weight = await sectionOf("Peso");
    // The card is lazy: its heading is there before its content, so wait for the field.
    await within(weight).findByLabelText("Oggi (kg)");
    expect(weight.textContent).toMatch(/Media 7 giorni80,5 kg/);
    expect(weight.textContent).toMatch(/2 pesate/);
    expect(weight.textContent).toMatch(/Ultima pesata ieri · dom 1 nov/);
    // The mean is one quiet row under the field, not a second tile with its own label stacked above its number.
    expect(weight.querySelector('[class*="_factsGrid_"]')).toBeNull();
    // Today is not logged: the field is right there, filled in with the last weight (one tap confirms it, the buttons move it).
    expect(((await within(weight).findByLabelText("Oggi (kg)")) as HTMLInputElement).value).toBe("80,0");
    expect(within(workout).getByRole("link", { name: "Registra una seduta già fatta" }).getAttribute("href")).toBe(`/training/log?sheet=add&planned=${uuid(120)}`);

    const shopping = await sectionOf("Spesa");
    expect(shopping.textContent).toMatch(/Da comprare3 voci/);
    expect(shopping.textContent).toMatch(/4,50/);
    // intervals.icu is not connected on this device: no part for it.
    expect(screen.queryByRole("heading", { name: "Attività" })).toBeNull();
  });

  it("has one filled button only: «Segna mangiato» is the primary, the weight confirmation is secondary (SNW-7804)", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await open("/", test);
    await loaded();
    const confirm = await screen.findByRole("button", { name: "Conferma 80,0 kg" });
    const mark = screen.getByRole("button", { name: "Segna mangiato: Colazione" });
    const filled = screen.getAllByRole("button").filter((button) => /_filled_/.test(button.className));
    expect(filled).toEqual([mark]);
    expect(confirm.className).toMatch(/_tonal_/);
  });

  it("marks the next meal eaten in one tap: kcal and pantry follow, it survives a new render, and Annulla takes it back", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await open("/", test);
    const before = (await ledger(test)).length;

    await userEvent.click(await screen.findByRole("button", { name: "Segna mangiato: Colazione" }));
    const meals = await sectionOf("Alimentazione");
    await waitFor(() => expect(meals.textContent).toMatch(/120 \/ 400 kcal/));
    expect(meals.textContent).toMatch(/Proteine6 g/);
    // The next meal is now lunch, and the pantry has the eggs taken out.
    expect((await sectionOf("Prossimo pasto")).textContent).toMatch(/Pranzo/);
    const log = await test.runtime.data.store.list("meal_log");
    expect(log).toHaveLength(1);
    expect((log[0]?.data as { plannedItemId: string }).plannedItemId).toBe(ID.monBreakfast);
    const rows = await ledger(test);
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((r) => r.data["kind"] === "consumption" && r.data["foodId"] === ID.eggs)).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0));
    await waitFor(async () => expect((await sectionOf("Prossimo pasto")).textContent).toMatch(/Colazione/));
    // The consumption was undone by a reversal, never edited away.
    expect((await ledger(test)).some((r) => r.data["kind"] === "reversal")).toBe(true);
  });

  describe("the weight card", () => {
    const weigh = async (test: TestRuntime, rows: readonly (readonly [string, number])[]): Promise<void> => {
      for (const [n, [on, weightKg]] of rows.entries()) {
        await put(test, "weigh_ins", uuid(200 + n), weighInToData({ id: uuid(200 + n), day: day(on), weightKg, source: "manual" }));
      }
    };
    const field = (weight: HTMLElement): HTMLInputElement => within(weight).getByLabelText("Oggi (kg)");

    it("with no weigh-in: an empty field and one invitation, nothing to save yet, no chart; the first weight is saved and taken back", async () => {
      const test = await createTestRuntime();
      await open("/", test);
      const weight = await sectionOf("Peso");
      expect((await within(weight).findByLabelText("Oggi (kg)") as HTMLInputElement).value).toBe("");
      expect(weight.textContent).toMatch(/Scrivi la prima pesata/);
      expect((within(weight).getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
      expect(within(weight).queryByRole("img")).toBeNull();
      // The buttons have nothing to step from.
      await userEvent.click(within(weight).getByRole("button", { name: "Aggiungi 0,1 kg" }));
      expect(field(weight).value).toBe("");

      await userEvent.type(field(weight), "80{Enter}");
      await waitFor(() => expect(weight.textContent).toMatch(/Pesata di oggi/));
      await userEvent.click(within(weight).getByRole("button", { name: "Annulla" }));
      await waitFor(async () => expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(0));
      expect(await within(weight).findByText(/Scrivi la prima pesata/)).toBeTruthy();
    });

    it("with one weight from yesterday: the field holds it, one tap confirms it as today's, and the mean says what unlocks it", async () => {
      const test = await createTestRuntime();
      await weigh(test, [["2026-11-01", 80]]);
      await put(test, "checkin_skips", uuid(140), { day: MON });
      await open("/", test);
      const weight = await sectionOf("Peso");
      await waitFor(() => expect(field(weight).value).toBe("80,0"));
      expect(weight.textContent).toMatch(/Ultima pesata ieri · dom 1 nov/);
      expect(weight.textContent).toMatch(/misurata a mano/);
      expect(weight.textContent).toMatch(/Servono 2 pesate in 7 giorni per la media: la prossima la sblocca\./);
      expect(within(weight).queryByRole("img")).toBeNull();
      // Not asked to weigh again: yesterday is fresh.
      expect(weight.textContent).not.toMatch(/Pesati e scrivi/);

      await userEvent.click(within(weight).getByRole("button", { name: "Conferma 80,0 kg" }));
      await waitFor(() => expect(weight.textContent).toMatch(/Pesata di oggi/));
      const rows = await test.runtime.data.store.list("weigh_ins");
      expect(rows.map((r) => r.data)).toContainEqual(expect.objectContaining({ day: MON, weightKg: 80, source: "manual" }));
      // The day is no longer «I record nothing», and the field is gone.
      expect(await test.runtime.data.store.list("checkin_skips")).toHaveLength(0);
      expect(within(weight).queryByLabelText("Oggi (kg)")).toBeNull();
      // Two readings in the week: the mean is shown, once, as the same as the weight just saved.
      expect(weight.textContent).toMatch(/Come l'ultima pesata/);
    });

    it("with an old weight: says how old it is in words and asks for a new one; the old value alone cannot be saved as today's", async () => {
      const test = await createTestRuntime();
      // Saturday 12 September is 51 days before Monday 2 November.
      await weigh(test, [["2026-09-12", 80]]);
      await open("/", test);
      const weight = await sectionOf("Peso");
      await waitFor(() => expect(field(weight).value).toBe("80,0"));
      expect(weight.textContent).toMatch(/Ultima pesata 51 giorni fa · sab 12 set/);
      expect(weight.textContent).toMatch(/Pesati e scrivi il valore di oggi\./);
      expect(weight.textContent).toMatch(/Servono 2 pesate in 7 giorni per la media\./);
      expect(weight.textContent).not.toMatch(/la prossima la sblocca/);
      expect((within(weight).getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(true);
      await userEvent.click(within(weight).getByRole("button", { name: "Aggiungi 0,1 kg" }));
      expect(field(weight).value).toBe("80,1");
      expect((within(weight).getByRole("button", { name: "Salva 80,1 kg" }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("with three or more weigh-ins in 30 days: the 7-day mean, the change of the week with sign and unit, and a trend that has its own table", async () => {
      const test = await createTestRuntime();
      await weigh(test, [["2026-10-20", 81], ["2026-10-22", 81], ["2026-10-24", 81], ["2026-10-28", 80], ["2026-10-30", 80], ["2026-11-01", 80]]);
      await open("/", test);
      const weight = await sectionOf("Peso");
      await waitFor(() => expect(field(weight).value).toBe("80,0"));
      expect(weight.textContent).toMatch(/Media 7 giorni/);
      expect(weight.textContent).toMatch(/3 pesate/);
      expect(weight.textContent).toMatch(/Variazione−1 kg/);
      expect(weight.textContent).toMatch(/Rispetto alla settimana prima/);
      const chart = await within(weight).findByRole("img", { name: /ultimi 30 giorni/ });
      expect(chart.getAttribute("aria-label")).toMatch(/da 81 a 80 kg/);
      // The same data as a table for everyone who cannot read the drawing: the day, the mean and the reading.
      const table = within(weight).getByRole("table", { hidden: true });
      expect(within(table).getAllByRole("row", { hidden: true })).toHaveLength(15);
      expect(within(table).getByRole("columnheader", { name: "Pesata (kg)", hidden: true })).toBeTruthy();
    });

    it("saves a changed weight (steps and typing), says so, and Annulla puts everything back; a wrong value is refused with the reason", async () => {
      const test = await createTestRuntime();
      await withWeek(test);
      await put(test, "checkin_skips", uuid(140), { day: MON });
      await open("/", test);
      const weight = await sectionOf("Peso");
      await waitFor(() => expect(field(weight).value).toBe("80,0"));

      await userEvent.clear(field(weight));
      await userEvent.type(field(weight), "7,9");
      await userEvent.click(within(weight).getByRole("button", { name: "Salva 7,9 kg" }));
      expect(await within(weight).findByText(/tra 20 e 400 kg/)).toBeTruthy();
      expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(2);

      await userEvent.clear(field(weight));
      await userEvent.type(field(weight), "80,2");
      await userEvent.click(within(weight).getByRole("button", { name: "Salva 80,2 kg" }));
      await waitFor(() => expect(weight.textContent).toMatch(/Pesata di oggi/));
      expect(weight.textContent).toMatch(/80,2/);
      expect(weight.textContent).toMatch(/salvata/);
      const rows = await test.runtime.data.store.list("weigh_ins");
      expect(rows.map((r) => r.data)).toContainEqual(expect.objectContaining({ day: MON, weightKg: 80.2, source: "manual" }));
      expect(await test.runtime.data.store.list("checkin_skips")).toHaveLength(0);

      await userEvent.click(within(weight).getByRole("button", { name: "Annulla" }));
      await waitFor(async () => expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(2));
      await waitFor(async () => expect(await test.runtime.data.store.list("checkin_skips")).toHaveLength(1));
      expect(await within(weight).findByLabelText("Oggi (kg)")).toBeTruthy();
    });
  });

  it("a recurring meal of today is eaten in one tap (in the plan and in the diary), and Annulla takes both back", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    const rule = must(createRecurringMeal({ id: uuid(950), name: "Cena fissa", slot: "dinner", weekdays: [0, 1, 2, 3, 4, 5, 6], refs: [{ kind: "food", foodId: ID.pasta, quantity: qty(80, "g") }], paused: false }));
    await put(test, "recurring_meals", rule.id, recurringMealToData(rule));
    const planned = (await test.runtime.data.store.list("plan_items")).length;
    await open("/", test);
    await userEvent.click(await screen.findByRole("button", { name: "Segna mangiato: Cena fissa" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    expect(await test.runtime.data.store.list("plan_items")).toHaveLength(planned + 1);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Segna mangiato: Cena fissa" })).toBeNull());

    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("plan_items")).toHaveLength(planned));
    expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0);
    expect(await screen.findByRole("button", { name: "Segna mangiato: Cena fissa" })).toBeTruthy();
  });

  it("a planned workout already done says so with its real duration, opens its record, and cannot be started again", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await put(test, "activities", uuid(130), activityToData({ id: uuid(130), source: "manual", sport: "running", day: MON, durationSeconds: 2100 }));
    await open("/", test);
    const workout = await sectionOf("Allenamento");
    const link = await within(workout).findByRole("link", { name: "Lungo di prova" });
    expect(link.getAttribute("href")).toBe(`/training/log/activity/${uuid(130)}`);
    expect(workout.textContent).toMatch(/Fatto/);
    expect(workout.textContent).toMatch(/35 min/);
    expect(within(workout).queryByRole("link", { name: /^Avvia/ })).toBeNull();
    expect(within(workout).queryByRole("link", { name: "Registra una seduta già fatta" })).toBeNull();
  });

  it("asks the effort of a workout done today with one tap, saves it as the log's detail does, and takes it back with a second tap", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await put(test, "activities", uuid(130), activityToData({ id: uuid(130), source: "manual", sport: "running", day: MON, durationSeconds: 2100 }));
    await open("/", test);
    const workout = await sectionOf("Allenamento");
    const scale = await within(workout).findByRole("group", { name: "Quanto è stato duro: Lungo di prova" });
    await userEvent.click(within(scale).getByRole("button", { name: "7" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("session_efforts")).map((r) => [r.id, (r.data as { rpe?: number } | null)?.rpe])).toEqual([[uuid(130), 7]]));
    expect(within(scale).getByRole("button", { name: "7" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(within(scale).getByRole("button", { name: "7" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("session_efforts")).toHaveLength(0));
  });

  it("offers no effort on a workout that is not done yet", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    await open("/", test);
    const workout = await sectionOf("Allenamento");
    await within(workout).findByText("Lungo di prova");
    expect(within(workout).queryByRole("group")).toBeNull();
  });

  it("says what to do when nothing is there yet, without a zero or a blank page", async () => {
    const test = await createTestRuntime();
    await open("/", test);
    expect(await screen.findByText("Niente in programma oggi")).toBeTruthy();
    // What follows the meals is drawn after them (nothing is pushed): it arrives a moment later.
    expect(await screen.findByText("Nessun allenamento oggi")).toBeTruthy();
    expect(await screen.findByText(/Scrivi la prima pesata/)).toBeTruthy();
    expect(await screen.findByText("Niente da comprare")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Prossimo pasto" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Attività" })).toBeNull();
  });

  it("does not invite to log the weight once today has one, and says so in English too", async () => {
    const test = await createTestRuntime();
    await put(test, "weigh_ins", uuid(101), weighInToData({ id: uuid(101), day: MON, weightKg: 79.5, source: "manual" }));
    await open("/", test, "en");
    const weight = await sectionOf("Weight");
    await within(weight).findByText("79.5");
    expect(weight.textContent).toMatch(/Today's weight/);
    expect(weight.textContent).toMatch(/measured by hand/);
    expect(within(weight).queryByLabelText("Today (kg)")).toBeNull();
    expect(within(weight).queryByRole("button", { name: /Save|Confirm/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Today");
  });

  it("sets an unreadable row aside with a warning and the rest still works", async () => {
    const test = await createTestRuntime();
    await withWeek(test);
    const ctx = test.runtime.data.ctx;
    await test.runtime.data.store.write([{ collection: "plan_items", id: uuid(255), data: { id: uuid(255), day: MON, slot: "lunch", ref: { kind: "food", foodId: ID.pasta, quantity: { amount: 0, unit: "g" } } }, hlc: ctx.clock.tick(), deleted: false }]);
    await open("/", test);
    await loaded();
    const meals = await sectionOf("Alimentazione");
    await within(meals).findByText(/Righe non leggibili lasciate fuori dal calcolo: 1\./);
    expect(meals.textContent).toMatch(/Pianificato 480 kcal/);
    expect(await sectionOf("Allenamento")).toBeTruthy();
  });

  it("shows the activity and the steps when intervals.icu is connected, without any energy figure", async () => {
    const test = await createTestRuntime();
    await connect(test);
    await put(test, "activities", uuid(130), activityToData({ id: uuid(130), source: "intervals", sport: "running", day: MON, startMinute: 420, durationSeconds: 2700, distanceMeters: 8200, energyKcal: 555 }));
    await put(test, "daily_steps", uuid(131), dailyStepsToData({ id: uuid(131), day: MON, steps: 8421, source: "intervals", provenance: "measured", scope: "whole-day" }));
    await open("/", test);
    const activity = await sectionOf("Attività");
    await within(activity).findByText("8421");
    expect(activity.textContent).toMatch(/45 min/);
    expect(activity.textContent).toMatch(/8,2 km/);
    // The 555 kcal of the session are not read here, so they cannot be counted twice with the steps.
    expect(activity.textContent).not.toMatch(/555/);
  });
  it("a part still waiting for its data keeps its reserved room and says it is busy (never an empty, unnamed box)", async () => {
    const test = await createTestRuntime();
    const list = test.runtime.data.store.list.bind(test.runtime.data.store);
    vi.spyOn(test.runtime.data.store, "list").mockImplementation((collection) => (collection === "planned_workouts" || collection === "weigh_ins" ? new Promise(() => undefined) : list(collection)));
    await open("/", test);
    for (const name of ["Allenamento", "Peso"]) {
      const room = (await sectionOf(name)).querySelector("[aria-busy='true']");
      expect(room, name).not.toBeNull();
      expect(room?.querySelector("[aria-hidden='true']"), name).not.toBeNull();
    }
  });
});

describe("Today: the reminders card (SNW-138, SNW-1172)", () => {
  // NOON is Monday 2/11/2026 12:00. Creatine 08:00 and 20:00 (the morning one is late), Vitamin D 08:00 with 3 doses left (low), since a week ago.
  const supplement = (n: number, name: string, times: string[], extra: object = {}) => put(test(), "supplements", uuid(n), supplementToData(must(createSupplement({ id: uuid(n), name, times, days: [], withFood: false, active: true, since: "2026-10-26" as never, ...extra }))));
  let current: TestRuntime | null = null;
  const test = (): TestRuntime => {
    if (current === null) throw new Error("no runtime");
    return current;
  };
  beforeEach(async () => {
    current = await createTestRuntime();
    await seed(current, { foods: [], recipes: [], plan: [] });
  });

  it("lists the doses still to take by time, ticks a whole time with one tap and offers the undo", async () => {
    await supplement(401, "Creatina", ["08:00", "20:00"]);
    await supplement(402, "Vitamina D", ["08:00"], { stock: 3 });
    await open("/", test());
    const card = await screen.findByRole("region", { name: "Promemoria" });
    expect(within(card).getByText("Creatina, Vitamina D")).toBeTruthy();
    expect(within(card).getByText("In ritardo")).toBeTruthy();
    expect(within(card).getByText("Scorta bassa: circa 3 giorni")).toBeTruthy();
    await userEvent.click(within(card).getByRole("button", { name: "Segna preso: Creatina, Vitamina D, 08:00" }));
    await waitFor(async () => expect((await test().runtime.data.store.list("supplement_intakes")).filter((r) => !r.deleted)).toHaveLength(2));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Promemoria" })).queryByText("Creatina, Vitamina D")).toBeNull());
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await test().runtime.data.store.list("supplement_intakes")).filter((r) => !r.deleted)).toHaveLength(0));
  });

  it("says in one quiet line what was not taken yesterday, and nothing when no supplement exists", async () => {
    await supplement(401, "Creatina", ["08:00"]);
    await open("/", test());
    expect(await screen.findByRole("link", { name: "Ieri non presi: Creatina" })).toBeTruthy();
  });

  it("is absent on a day with nothing to say", async () => {
    await open("/", test());
    await screen.findByRole("region", { name: "Alimentazione" });
    expect(screen.queryByRole("region", { name: "Promemoria" })).toBeNull();
  });
});

describe("Today: the daily need (SNW-524)", () => {
  it("shows the observed need and where the day stands against it, and nothing when the need cannot be calculated yet", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [], recipes: [], plan: [] });
    await open("/", test);
    await screen.findByRole("region", { name: "Alimentazione" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("region", { name: "Fabbisogno" })).toBeNull();
  });

  it("14 days of 2800 kcal with the weight falling 0.05 kg a day make the need 3081 kcal (as in the Energy screen); today's 2800 is 281 under it", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [], recipes: [], plan: [] });
    const profile = await putRecord(test.runtime.data.ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData({ sex: "male", birthDate: "1996-11-02" as never, heightCm: 178 }));
    expect(profile.ok).toBe(true);
    const food = await seedFood(test, { kcal: 400 });
    for (let i = 0; i < 14; i += 1) {
      const dayN = addDays(MON, -13 + i);
      await seedWeighIn(test, dayN, 72 - 0.05 * i);
      await seedMeal(test, dayN, food, 700);
    }
    await open("/", test);
    const tile = await screen.findByRole("region", { name: "Fabbisogno" });
    expect(within(tile).getByText("3081")).toBeTruthy();
    expect(within(tile).getByText("Derivato")).toBeTruthy();
    expect(within(tile).getByText(/Finora oggi: .281 kcal rispetto al fabbisogno/)).toBeTruthy();
  });
});
