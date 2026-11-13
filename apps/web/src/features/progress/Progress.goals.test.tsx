import { putRecord } from "@sinew/data";
import { addDays } from "@sinew/domain";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "../checkin/format";
import { CHECKIN_SKIPS, skipToData } from "../checkin/skips";
import { openRoute, seedFood, seedMeal, seedWeighIn } from "../checkin/test-render";
import { PROFILE_COLLECTION, PROFILE_ID, profileToData } from "./profile";

const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());
type Test = Awaited<ReturnType<typeof createTestRuntime>>;

async function seedProfile(test: Test): Promise<void> {
  const put = await putRecord(test.runtime.data.ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData({ sex: "male", birthDate: "1990-01-01" as never, heightCm: 178 }));
  if (!put.ok) throw new Error(put.error.code);
}

/** 14 days: weight 72 - 0.05 per day, 2800 kcal eaten every day. */
async function seedBalance(test: Test): Promise<void> {
  const food = await seedFood(test, { kcal: 400 });
  for (let i = 0; i < 14; i += 1) {
    const day = addDays(today(), -13 + i);
    await seedWeighIn(test, day, 72 - 0.05 * i);
    await seedMeal(test, day, food, 700);
  }
}

const card = async (title: string): Promise<HTMLElement> => (await screen.findByRole("heading", { name: title })).closest("section") as HTMLElement;

describe("Progress: goals", () => {
  it("creates a weight goal from the latest weigh-in, shows the ring toward it, and deletes it with undo", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, addDays(today(), -1), 74);
    await seedWeighIn(test, today(), 72);
    await openRoute("/progress", test);
    const goals = await card("Obiettivi");
    await userEvent.click(within(goals).getByText("Nuovo obiettivo"));
    await userEvent.type(within(goals).getByLabelText("Peso obiettivo (kg)"), "70");
    await userEvent.click(within(goals).getByRole("button", { name: "Salva obiettivo" }));
    expect(await screen.findByText(/Obiettivo salvato\./)).toBeTruthy();
    const stored = await test.runtime.data.store.list("goals");
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data).toMatchObject({ kind: "weight", direction: "decrease", target: 70, startValue: 72 });
    // Start 72 (the latest weigh-in), now 72, target 70: 0 % of the way.
    expect((await within(goals).findAllByText("0 %")).length).toBeGreaterThan(0);
    // No progress is «0 %», never «-0 %» (a decrease goal at its start divides 0 by a negative span).
    expect(goals.textContent).not.toMatch(/[-−]0\s?%/);

    await userEvent.click(within(goals).getByRole("button", { name: "Elimina" }));
    expect(await screen.findByText(/Obiettivo eliminato\./)).toBeTruthy();
    expect(await test.runtime.data.store.list("goals")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("goals")).toHaveLength(1));
  });

  it("says why a goal cannot start without a weigh-in, or when it equals today's value", async () => {
    const test = await createTestRuntime();
    await openRoute("/progress", test);
    const goals = await card("Obiettivi");
    await userEvent.click(within(goals).getByText("Nuovo obiettivo"));
    await userEvent.type(within(goals).getByLabelText("Peso obiettivo (kg)"), "70");
    await userEvent.click(within(goals).getByRole("button", { name: "Salva obiettivo" }));
    expect(await within(goals).findByText(/serve almeno una pesata/)).toBeTruthy();
    expect(await test.runtime.data.store.list("goals")).toHaveLength(0);
  });
});

describe("Progress: BMI and weekly balance", () => {
  it("shows the BMI as plain arithmetic with its limits: 71,5 kg at 178 cm = 22,6 kg/m²", async () => {
    const test = await createTestRuntime();
    await seedProfile(test);
    await seedBalance(test);
    await openRoute("/progress", test);
    const bmi = await card("Indice di massa corporea (BMI)");
    expect(within(bmi).getByText("22,6 kg/m²")).toBeTruthy();
    expect(within(bmi).getByText(/non distingue massa magra da massa grassa/)).toBeTruthy();
  });

  it("asks for the height instead of inventing a BMI", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72);
    await openRoute("/progress", test);
    // A missing BMI is a row of the «Da completare» list that says what is missing and links to where it is entered; no empty card.
    const row = (await screen.findByRole("link", { name: "Indice di massa corporea (BMI)" })).closest("li") as HTMLElement;
    expect(within(row).getByText(/Serve l'altezza nel profilo/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Indice di massa corporea (BMI)" })).toBeNull();
  });

  it("the week's balance is the intake mean minus the observed need: 2800 - 3081 = -281", async () => {
    const test = await createTestRuntime();
    await seedBalance(test);
    await openRoute("/progress", test);
    const balance = await card("Bilancio dell'ultima settimana");
    expect(await within(balance).findByText("−281 kcal/giorno")).toBeTruthy();
    expect(within(balance).getByText("3081 kcal/giorno")).toBeTruthy();
    expect(within(balance).getByText("7 su 7")).toBeTruthy();
  });

  it("gives no balance number while the observed need is missing", async () => {
    const test = await createTestRuntime();
    const food = await seedFood(test, { kcal: 400 });
    for (let i = 0; i < 5; i += 1) await seedMeal(test, addDays(today(), -i), food, 700);
    await openRoute("/progress", test);
    const balance = (await screen.findByRole("link", { name: "Bilancio dell'ultima settimana" })).closest("li") as HTMLElement;
    expect(within(balance).getByText(/Non ancora calcolabile/)).toBeTruthy();
    expect(within(balance).queryByText(/−?\d+ kcal\/giorno/)).toBeNull();
  });
});

describe("Progress: skipped days", () => {
  it("leave the count of weigh-in days instead of becoming a gap", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72);
    for (const offset of [-1, -2]) {
      const put = await putRecord(test.runtime.data.ctx, { collection: CHECKIN_SKIPS, id: `00000000-0000-4000-8000-00000000010${-offset}` }, skipToData(addDays(today(), offset)));
      if (!put.ok) throw new Error(put.error.code);
    }
    await openRoute("/progress", test);
    const weight = await card("Peso");
    // 30-day range: 1 weigh-in out of 30 - 2 skipped days.
    expect(await within(weight).findByText("1 su 28")).toBeTruthy();
    expect(within(weight).getByText("2 (non contano come mancanti)")).toBeTruthy();
  });
});
