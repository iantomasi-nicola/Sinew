import { BODY_COMPOSITION_SETTINGS_COLLECTION, BODY_COMPOSITION_SETTINGS_ID, bodyCompositionSettingsToData, putRecord, scaleMeasurementToData } from "@sinew/data";
import { addDays, createScaleMeasurement } from "@sinew/domain";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "../checkin/format";
import { openRoute, seedFood, seedMeal, seedWeighIn } from "../checkin/test-render";
import { SCALE_MEASUREMENTS_COLLECTION } from "../scale/record";
import { PROFILE_COLLECTION, PROFILE_ID, profileToData } from "./profile";

const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());

/** The same series as the trend test: week before 73.0, 72.8, 72.6 (mean 72.8); last week 72.4, 72.2, 72.0, 72.2 (mean 72.2). */
async function seedSeries(test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<void> {
  for (const [offset, kg] of [[-13, 73.0], [-10, 72.8], [-8, 72.6], [-6, 72.4], [-3, 72.2], [-1, 72.0], [0, 72.2]] as const) {
    await seedWeighIn(test, addDays(today(), offset), kg);
  }
}

/** The facts list of a card, as label -> value. */
function facts(card: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dt of card.querySelectorAll("dt")) out[dt.textContent ?? ""] = (dt.nextElementSibling?.textContent ?? "").trim();
  return out;
}

const card = async (title: string): Promise<HTMLElement> => (await screen.findByRole("heading", { name: title })).closest("section") as HTMLElement;

describe("Progress", () => {
  it("says what is missing instead of drawing empty charts", async () => {
    await openRoute("/progress", await createTestRuntime());
    expect(await screen.findByText("Nessuna pesata nel periodo")).toBeTruthy();
    expect(screen.getByText("Nessun pasto registrato nel periodo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Vai al Check-in" })).toBeTruthy();
  });

  it("SNW-1242: shows the body-composition estimate over the weeks only when the person turned it on, with its range and its weak method said", async () => {
    const test = await createTestRuntime();
    const ctx = test.runtime.data.ctx;
    await putRecord(ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData({ sex: "male", birthDate: "1996-05-01" as never, heightCm: 178 }));
    for (let i = 0; i < 15; i += 1) {
      const made = createScaleMeasurement({ id: `00000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, "0")}`, day: addDays(today(), -14 + i), minuteOfDay: 430, weightKg: 74 - 0.1 * i, impedance50kHzOhm: 500, impedance250kHzOhm: 420, standard: true });
      if (!made.ok) throw new Error(made.error);
      await putRecord(ctx, { collection: SCALE_MEASUREMENTS_COLLECTION, id: made.value.id }, scaleMeasurementToData(made.value));
    }
    await openRoute("/progress", test);
    await screen.findByText("Nessuna pesata nel periodo");
    expect(screen.queryByRole("heading", { name: "Composizione corporea (stima)" })).toBeNull();
    await putRecord(ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, bodyCompositionSettingsToData({ estimateEnabled: true }));
    const composition = await card("Composizione corporea (stima)");
    expect(within(composition).getByText(/non è validata per questo/)).toBeTruthy();
    expect(within(composition).getByText("Stimato")).toBeTruthy();
  });

  it("SNW-5100: opens the running tests from the page, next to the other logs", async () => {
    await openRoute("/progress", await createTestRuntime());
    const link = await screen.findByRole("link", { name: "Apri i test di corsa" });
    expect(link.getAttribute("href")).toBe("/progress/runtests");
  });

  it("with a single weigh-in explains why there is no line and invites a second one, instead of an empty chart", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72);
    await openRoute("/progress", test);
    const weight = await card("Peso");
    expect(await within(weight).findByText("Un solo punto, ancora nessun andamento")).toBeTruthy();
    expect(within(weight).getByRole("link", { name: "Vai al Check-in" })).toBeTruthy();
    expect(within(weight).queryByRole("img")).toBeNull();
    expect(within(weight).queryByRole("radio", { name: "Settimana" })).toBeNull();
  });

  it("shows the 7-day mean and the weekly change computed by hand, with the weigh-in days out of the period", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    await openRoute("/progress", test);
    const weight = await card("Peso");
    await within(weight).findByText("Media degli ultimi 7 giorni");
    const f = facts(weight);
    // 72.2 is the mean of 72.4, 72.2, 72.0, 72.2; the week before is 72.8; 72.2 - 72.8 = -0.6.
    expect(f["Media degli ultimi 7 giorni"]).toContain("72,2 kg");
    expect(f["Media degli ultimi 7 giorni"]).toContain("Derivato");
    expect(f["Sulla settimana prima"]).toBe("−0,6 kg");
    expect(f["Giorni con una pesata"]).toBe("7 su 30");
  });

  it("offers the equivalent table of the chart, and a weekly view with the weekly changes", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    await openRoute("/progress", test);
    const daily = await screen.findByRole("table", { name: /Peso e media di 7 giorni, ultimi 30 giorni/ });
    const todayRow = within(daily).getAllByRole("row").at(-1) as HTMLElement;
    // Last row: the day is its header; the cells are the weight (72,2) and the 7-day mean (72,2).
    expect(within(todayRow).getAllByRole("cell").map((c) => c.textContent)).toEqual(["72,2", "72,2"]);

    await userEvent.click(screen.getByRole("radio", { name: "Settimana" }));
    const weekly = await screen.findByRole("table", { name: /Variazione del peso settimana per settimana/ });
    const last = within(weekly).getAllByRole("row").at(-1) as HTMLElement;
    expect(within(last).getAllByRole("cell").at(-1)?.textContent).toBe("−0,6");
  });

  it("changes the period with the chips and keeps the counts honest", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    await openRoute("/progress", test);
    await screen.findByText("7 su 30");
    await userEvent.click(screen.getByRole("radio", { name: "7 giorni" }));
    expect(await screen.findByText("4 su 7")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "7 giorni" }) as HTMLInputElement).checked).toBe(true);
  });

  it("summarises what was actually eaten: average per logged day, and unlogged days are not zero", async () => {
    const test = await createTestRuntime();
    const rice = await seedFood(test, { kcal: 400, protein: 8, carbs: 80, fat: 1 });
    // 700 g and 350 g: 2800 and 1400 kcal; the mean over the two logged days is 2100, not over thirty.
    await seedMeal(test, addDays(today(), -2), rice, 700);
    await seedMeal(test, addDays(today(), -1), rice, 350);
    await openRoute("/progress", test);
    const nutrition = await card("Alimentazione consumata");
    await within(nutrition).findByText("Energia media");
    const f = facts(nutrition);
    expect(f["Giorni con pasti registrati"]).toBe("2 su 30");
    expect(f["Energia media"]).toBe("2100 kcal/giorno");
    // Protein: 700 g -> 56 g, 350 g -> 28 g, mean 42. Carbohydrates 560 and 280, mean 420. Fat 7 and 3.5, mean 5.25 -> 5.
    expect(f["Proteine"]).toBe("42 g/giorno");
    expect(f["Carboidrati"]).toBe("420 g/giorno");
    expect(f["Grassi"]).toBe("5 g/giorno");
    // No limit saved: the screen points to where it is set, and invents none.
    expect(within(nutrition).getByRole("link", { name: "Imposta il limite" })).toBeTruthy();
    const table = within(nutrition).getByRole("table", { name: /Energia mangiata ogni giorno/ });
    const cells = within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]?.textContent);
    expect(cells.filter((c) => c === "Nessun dato")).toHaveLength(28);
    expect(cells.filter((c) => c === "2800" || c === "1400")).toHaveLength(2);
  });

  it("marks an average as incomplete when some food has no energy value, and never calls it zero", async () => {
    const test = await createTestRuntime();
    const mystery = await seedFood(test, { kcal: null, protein: 10 });
    await seedMeal(test, addDays(today(), -1), mystery, 100);
    await openRoute("/progress", test);
    const nutrition = await card("Alimentazione consumata");
    await within(nutrition).findByText("Energia media");
    expect(facts(nutrition)["Energia media"]).toContain("dato incompleto");
    expect(within(nutrition).getByText(/Dato incompleto: alcuni alimenti/)).toBeTruthy();
  });

  it("explains a meal that points to a food that is gone, without hiding the weight", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    const rice = await seedFood(test, { kcal: 400 });
    await seedMeal(test, addDays(today(), -1), rice, 100);
    await test.runtime.data.store.list("foods").then(async (records) => {
      const { removeRecord } = await import("@sinew/data");
      for (const r of records) await removeRecord(test.runtime.data.ctx, { collection: "foods", id: r.id });
    });
    await openRoute("/progress", test);
    expect(await screen.findByText("Non riesco a leggere i pasti")).toBeTruthy();
    expect(await screen.findByText(/Giorni non leggibili: 1/)).toBeTruthy();
    expect(await card("Peso")).toBeTruthy();
  });

  it("uses the chosen language", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    await openRoute("/progress", test, "en");
    expect(await screen.findByText("Average of the last 7 days")).toBeTruthy();
    expect(facts(await card("Weight"))["Days with a weigh-in"]).toBe("7 of 30");
  });

  it("keeps the explanations closed until asked for", async () => {
    const test = await createTestRuntime();
    await seedSeries(test);
    await openRoute("/progress", test);
    const summary = await screen.findByText("Come sono calcolati");
    expect((summary.closest("details") as HTMLDetailsElement).open).toBe(false);
  });
});
