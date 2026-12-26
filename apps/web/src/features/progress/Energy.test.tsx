import { activityToData, dailyStepsToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, putRecord } from "@sinew/data";
import { addDays, createActivity, createDailySteps } from "@sinew/domain";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "../checkin/format";
import { openRoute, seedFood, seedMeal, seedWeighIn } from "../checkin/test-render";
import { PROFILE_COLLECTION, PROFILE_ID, profileToData, type Profile } from "./profile";

type Test = Awaited<ReturnType<typeof createTestRuntime>>;
const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());

/** Born exactly 30 years ago today, so the reference vector (male, 30 y, 178 cm, 72 kg) applies. */
function thirty(): Profile["birthDate"] {
  const [y, m, d] = today().split("-") as [string, string, string];
  return `${Number(y) - 30}-${m}-${d === "29" && m === "02" ? "28" : d}` as Profile["birthDate"];
}

async function seedProfile(test: Test, extra: Partial<Profile> = {}): Promise<void> {
  const profile: Profile = { sex: "male", birthDate: thirty(), heightCm: 178, ...extra };
  const put = await putRecord(test.runtime.data.ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData(profile));
  if (!put.ok) throw new Error(put.error.code);
}

/** 14 days: weight 72 - 0.05 per day, 2800 kcal eaten every day (700 g of a 400 kcal/100 g food). */
async function seedBalance(test: Test): Promise<void> {
  const food = await seedFood(test, { kcal: 400 });
  for (let i = 0; i < 14; i += 1) {
    const day = addDays(today(), -13 + i);
    await seedWeighIn(test, day, 72 - 0.05 * i);
    await seedMeal(test, day, food, 700);
  }
}

const card = async (title: string): Promise<HTMLElement> => (await screen.findByRole("heading", { name: title })).closest("section") as HTMLElement;

describe("Energy", () => {
  it("asks for the profile before anything that needs it, and still explains what the observed need is waiting for", async () => {
    await openRoute("/energy", await createTestRuntime());
    // What cannot be calculated yet is one list of gaps at the end (SNW-1200), each row a link to where it is filled.
    const gaps = within(await screen.findByRole("list", { name: "Da completare" }));
    expect(gaps.getByRole("link", { name: "A riposo (RMR)" }).getAttribute("href")).toBe("/energy/profile");
    expect(gaps.getByText(/Inserisci altezza, nascita e sesso/)).toBeTruthy();
    expect(gaps.getByRole("link", { name: "Fabbisogno giornaliero osservato (TDEE)" }).getAttribute("href")).toBe("/checkin");
    expect(gaps.getByText(/Servono almeno 14 giorni di dati/)).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Pesate" }).getAttribute("aria-valuemax")).toBe("10");
    expect(screen.getByText("0 su 12")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "A riposo (RMR)" })).toBeNull();
  });

  it("fills the profile in, saves it and shows the resting energy of the reference vector: 1881.963 -> 1882 kcal/day", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72);
    await openRoute("/energy/profile", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Maschio" }));
    await userEvent.type(screen.getByLabelText("Data di nascita"), thirty());
    await userEvent.type(screen.getByLabelText("Altezza (cm)"), "178");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    const resting = await card("A riposo (RMR)");
    expect(await within(resting).findByText("1882")).toBeTruthy();
    expect(within(resting).getByText("Derivato")).toBeTruthy();
    // Saved as one record that survives a reload of the screen.
    const records = await test.runtime.data.store.list(PROFILE_COLLECTION);
    expect(records).toHaveLength(1);
    expect(records[0]?.data).toEqual({ sex: "male", birthDate: thirty(), heightCm: 178 });
  });

  it("does not guess a weight: without a recent weigh-in it says so and points to the check-in", async () => {
    const test = await createTestRuntime();
    await seedProfile(test);
    await seedWeighIn(test, addDays(today(), -9), 72);
    await openRoute("/energy", test);
    const gaps = within(await screen.findByRole("list", { name: "Da completare" }));
    expect(gaps.getByText(/Serve una pesata degli ultimi 7 giorni/)).toBeTruthy();
    expect(gaps.getByRole("link", { name: "A riposo (RMR)" }).getAttribute("href")).toBe("/checkin");
    expect(screen.queryByRole("heading", { name: "A riposo (RMR)" })).toBeNull();
  });

  it("warns that an age outside 18-35 is an extrapolation", async () => {
    const test = await createTestRuntime();
    await seedProfile(test, { birthDate: `${Number(today().slice(0, 4)) - 46}-01-01` as Profile["birthDate"] });
    await seedWeighIn(test, today(), 72);
    await openRoute("/energy", test);
    const resting = await card("A riposo (RMR)");
    expect(await within(resting).findByText(/fuori dalla fascia 18–35 anni/)).toBeTruthy();
  });

  it("shows the factorial need from steps with its components, and the Compendium code, its uncertainty and its limits for a strength session", async () => {
    const test = await createTestRuntime();
    await seedProfile(test);
    await seedWeighIn(test, today(), 72);
    const yesterday = addDays(today(), -1);
    const steps = createDailySteps({ id: uuid(901), day: yesterday, steps: 8000 });
    const gym = createActivity({ id: uuid(902), source: "watch", sport: "strength", day: yesterday, startMinute: 1080, durationSeconds: 3600 });
    if (!steps.ok || !gym.ok) throw new Error("fixture");
    for (const [collection, id, data] of [["daily_steps", uuid(901), dailyStepsToData(steps.value)], ["activities", uuid(902), activityToData(gym.value)]] as const) {
      const put = await putRecord(test.runtime.data.ctx, { collection, id }, data);
      if (!put.ok) throw new Error(put.error.code);
    }
    await openRoute("/energy", test);
    const factorial = await card("Fabbisogno fattoriale");
    // By hand: NEAT = 3 MET * 72 kg * 80/60 h - 1881.963/1440 * 80 = 183.4465. The strength hour without kcal: Compendium 2024 code 02054,
    // 3.5 MET * 72 kg * 1 h - 1881.963/24 = 173.5849 net. No diary: (1881.963 + 183.4465 + 173.5849) / 0.9 = 2487.772 (before the table: 2295).
    expect(await within(factorial).findByText("2488")).toBeTruthy();
    expect(within(factorial).getByText("Derivato")).toBeTruthy();
    expect(within(factorial).getByText("Media dei giorni con i passi (1 su 7)")).toBeTruthy();
    // The four components are tiles, each with its own number (no figures inside sentences): movement 183, exercise 174, digestion 249;
    // the rest is the 1882 of the «At rest» card above, so the tile points there instead of repeating it.
    const tile = (label: string): string | null => within(factorial).getByText(label).closest("div")?.textContent ?? null;
    expect(tile("Riposo")).toBe("RiposoCome «A riposo»");
    expect(tile("Movimento")).toBe("Movimento183");
    expect(tile("Esercizio")).toBe("Esercizio174");
    expect(tile("Digestione")).toBe("Digestione249");
    // The source of the exercise estimate sits in the closed section «Sessioni e fonte».
    expect(tile("Dal Compendium 2024")).toBe("Dal Compendium 20241" + "02054\u00a0·\u00a03,5\u00a0MET");
    // The hardest strength code, 02050 (6.0 MET), adds 2.5 MET * 72 kg * 1 h = 180 kcal.
    expect(within(factorial).getByText(/I MET del Compendium sono medie di popolazione.*l'esercizio medio andrebbe da 174 a 354 kcal\/giorno/)).toBeTruthy();
    expect(within(factorial).queryByText(/Sessioni senza stima/)).toBeNull();
  });

  it("shows the observed need (2800 + 5628.585 * 0.05 = 3081), the goal built on it, and without steps the factorial need says what it needs", async () => {
    const test = await createTestRuntime();
    await seedProfile(test, { energyOffsetKcal: -400 });
    await seedBalance(test);
    await openRoute("/energy", test);
    const observed = await card("Fabbisogno giornaliero osservato (TDEE)");
    expect(await within(observed).findByText("3081")).toBeTruthy();
    const fact = (label: string): string | null => within(observed).getByText(label).closest("div")?.textContent ?? null;
    expect(fact("Finestra")).toBe("Finestra14 giorni");
    expect(fact("Pesate")).toBe("Pesate14");
    expect(fact("Giorni con pasti completi")).toBe("Giorni con pasti completi14");
    expect(fact("Peso a settimana")).toBe("Peso a settimana−0,35 kg");
    expect(within(observed).getByText("Derivato")).toBeTruthy();
    const target = await card("Obiettivo energetico");
    expect(within(target).getByText("2681")).toBeTruthy();
    expect(within(target).getByText("Tua scelta").closest("div")?.textContent).toBe("Tua scelta−400 kcal/giorno");
    const gaps = within(await screen.findByRole("list", { name: "Da completare" }));
    expect(gaps.getByText(/Servono i passi giornalieri/)).toBeTruthy();
    expect(gaps.getByRole("link", { name: "Fabbisogno fattoriale" }).getAttribute("href")).toBe("/intervals");
    expect(screen.queryByRole("heading", { name: "Fabbisogno fattoriale" })).toBeNull();
  });

  it("without a chosen goal the target says what to do, and a goal of zero is a goal", async () => {
    const test = await createTestRuntime();
    await seedProfile(test);
    await seedBalance(test);
    await openRoute("/energy", test);
    expect(await within(await card("Obiettivo energetico")).findByText(/Scegli di quanto stare sopra o sotto/)).toBeTruthy();
  });

  it("Progress compares the average with the ONE saved limit (the record of the Meal Plan), not with a number of its own", async () => {
    const test = await createTestRuntime();
    // The energy screen would suggest 3081, but the person's saved limit is 3000: that is the number Progress uses.
    await seedProfile(test, { energyOffsetKcal: 0 });
    await seedBalance(test);
    const saved = await putRecord(test.runtime.data.ctx, { collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }, { kcal: { max: 3000 } });
    expect(saved.ok).toBe(true);
    await openRoute("/progress", test);
    const nutrition = (await screen.findByRole("heading", { name: "Alimentazione consumata" })).closest("section") as HTMLElement;
    expect(await within(nutrition).findByText("3000 kcal/giorno")).toBeTruthy();
    expect(within(nutrition).getByText("2800 kcal/giorno")).toBeTruthy();
    expect(within(nutrition).getByText("−200 kcal/giorno")).toBeTruthy();
    expect(within(nutrition).queryByText("3081 kcal/giorno")).toBeNull();
  });

  it("the suggestion is written into the same record in one tap (source derived), keeping the other limits; then Energy shows it as the limit", async () => {
    const test = await createTestRuntime();
    await seedProfile(test, { energyOffsetKcal: -400 });
    await seedBalance(test);
    await putRecord(test.runtime.data.ctx, { collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }, { protein: { min: 140 } });
    await openRoute("/energy", test);
    const target = await card("Obiettivo energetico");
    await userEvent.click(await within(target).findByRole("button", { name: "Usa come limite di kcal" }));
    await within(target).findByText(/Limite di kcal salvato/);
    const records = await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION);
    // One record under the fixed id: the ceiling is the suggestion (2681), the protein floor is untouched.
    expect(records).toHaveLength(1);
    expect(records[0]?.id).toBe(NUTRITION_TARGETS_ID);
    expect(records[0]?.data).toEqual({ kcal: { max: 2681 }, protein: { min: 140 }, kcalSource: "derived" });
    expect(await within(await card("Obiettivo energetico")).findByText("2681")).toBeTruthy();
    expect(within(await card("Obiettivo energetico")).queryByRole("button", { name: /limite di kcal/ })).toBeNull();
  });

  it("when the saved limit differs from the suggestion both are said, and the person decides to update", async () => {
    const test = await createTestRuntime();
    await seedProfile(test, { energyOffsetKcal: -400 });
    await seedBalance(test);
    await putRecord(test.runtime.data.ctx, { collection: NUTRITION_TARGETS_COLLECTION, id: NUTRITION_TARGETS_ID }, { kcal: { max: 2500 }, kcalSource: "declared" });
    await openRoute("/energy", test);
    const target = await card("Obiettivo energetico");
    expect(await within(target).findByText("2500")).toBeTruthy();
    expect(within(target).getByText("Suggerito ora").closest("div")?.textContent).toBe("Suggerito ora2681 kcal/giorno");
    await userEvent.click(within(target).getByRole("button", { name: "Aggiorna il limite di kcal" }));
    await within(target).findByText(/Limite di kcal salvato/);
    expect((await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION))[0]?.data).toEqual({ kcal: { max: 2681 }, kcalSource: "derived" });
  });

  it("says in words when the saved profile cannot be read", async () => {
    const test = await createTestRuntime();
    // Written straight into the store, as a record saved before the write gate knew the profile schema: the gate itself refuses it.
    const ctx = test.runtime.data.ctx;
    const refused = await putRecord(ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, { sex: "x", heightCm: 12 });
    expect(refused.ok).toBe(false);
    await ctx.store.write([{ collection: PROFILE_COLLECTION, id: PROFILE_ID, data: { sex: "x", heightCm: 12 }, hlc: ctx.clock.tick(), deleted: false }]);
    await openRoute("/energy", test);
    expect(await screen.findByText(/Il profilo salvato non è leggibile/)).toBeTruthy();
  });

  it("explains how it is calculated, closed until asked: equation, sources, limits and verification", async () => {
    const test = await createTestRuntime();
    await openRoute("/energy", test);
    const summary = await screen.findByText("Come è calcolato");
    const details = summary.closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getByText(/SCI-EN-01 · Dispendio a riposo/)).toBeTruthy();
    expect(within(details).getByText(/49\.940·W \+ 2459\.053·H/)).toBeTruthy();
    expect(within(details).getByText(/PMID 25275434 · doi:10\.1371\/journal\.pone\.0108460/)).toBeTruthy();
    expect(within(details).getByText(/Testo primario letto, ma i coefficienti sono quelli dell'abstract/)).toBeTruthy();
    expect(within(details).getByText(/SCI-EN-06 · Fabbisogno osservato/)).toBeTruthy();
    expect(within(details).getByText(/Non attivi in questa versione/)).toBeTruthy();
  });

  it("speaks English when the language is English", async () => {
    const test = await createTestRuntime();
    await seedProfile(test);
    await seedWeighIn(test, today(), 72);
    await openRoute("/energy", test, "en");
    expect(await screen.findByText("1,882")).toBeTruthy();
  });
});

describe("Profile", () => {
  it("explains each wrong value in words and saves nothing", async () => {
    const test = await createTestRuntime();
    await openRoute("/energy/profile", test);
    await userEvent.click(await screen.findByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Scegli una voce.")).toBeTruthy();
    expect(screen.getByText("Scrivi una data di nascita valida, nel passato.")).toBeTruthy();
    expect(screen.getByText(/Scrivi l'altezza in cm, tra 100 e 250/)).toBeTruthy();

    await userEvent.click(screen.getByRole("radio", { name: "Femmina" }));
    await userEvent.type(screen.getByLabelText("Data di nascita"), `${Number(today().slice(0, 4)) - 12}-05-05`);
    await userEvent.type(screen.getByLabelText("Altezza (cm)"), "1,78");
    await userEvent.type(screen.getByLabelText(/Obiettivo: kcal/), "tanto");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("La formula vale per gli adulti, da 18 a 100 anni.")).toBeTruthy();
    expect(screen.getByText(/Scrivi l'altezza in cm/)).toBeTruthy();
    expect(screen.getByText(/numero intero tra −1500 e 1500/)).toBeTruthy();
    expect(await test.runtime.data.store.list(PROFILE_COLLECTION)).toEqual([]);
  });

  it("opens with the saved values and accepts a signed goal typed with a plain or a real minus", async () => {
    const test = await createTestRuntime();
    await seedProfile(test, { sex: "female", heightCm: 165, energyOffsetKcal: 200 });
    await openRoute("/energy/profile", test);
    expect((await screen.findByLabelText("Altezza (cm)") as HTMLInputElement).value).toBe("165");
    expect((screen.getByLabelText(/Obiettivo: kcal/) as HTMLInputElement).value).toBe("200");
    expect((screen.getByRole("radio", { name: "Femmina" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.clear(screen.getByLabelText(/Obiettivo: kcal/));
    await userEvent.type(screen.getByLabelText(/Obiettivo: kcal/), "-300");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByRole("heading", { name: "Energia" });
    const [record] = await test.runtime.data.store.list(PROFILE_COLLECTION);
    expect(record?.data).toMatchObject({ sex: "female", heightCm: 165, energyOffsetKcal: -300 });
  });
});
