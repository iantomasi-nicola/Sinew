import { dailyWellnessFromData, putRecord, dailyWellnessToData } from "@sinew/data";
import { createDailyWellness } from "@sinew/domain";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "./format";
import { readWeighIns } from "./records";
import { readSkips } from "./skips";
import { openRoute, seedWeighIn } from "./test-render";

const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());
type Test = Awaited<ReturnType<typeof createTestRuntime>>;
const weights = async (t: Test) => readWeighIns(await t.runtime.data.store.list("weigh_ins")).rows;
const skips = async (t: Test) => readSkips(await t.runtime.data.store.list("checkin_skips")).skips;
const wellness = async (t: Test) => (await t.runtime.data.store.list("daily_wellness")).map((r) => dailyWellnessFromData(r.data));

describe("Check-in: skip the day", () => {
  it("declares the day skipped without creating a weight, and undoes it", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await userEvent.click(await screen.findByRole("button", { name: "Salta oggi" }));
    expect(await screen.findByText(/Giorno saltato\./)).toBeTruthy();
    expect(screen.getByText(/Non è un dato mancante/)).toBeTruthy();
    expect([...(await skips(test)).keys()]).toEqual([today()]);
    // No weight of 0 or any other value was written.
    expect(await weights(test)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByText(/tutto com'era prima/);
    expect((await skips(test)).size).toBe(0);
  });

  it("the skip can be taken back, and is not offered on a day that has a weigh-in", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await userEvent.click(await screen.findByRole("button", { name: "Salta oggi" }));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla il salto" }));
    await screen.findByText(/Salto annullato\./);
    expect((await skips(test)).size).toBe(0);
    expect(screen.getByRole("button", { name: "Salta oggi" })).toBeTruthy();
  });

  it("saving a weight on a skipped day ends the skip", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await userEvent.click(await screen.findByRole("button", { name: "Salta oggi" }));
    await screen.findByText(/Giorno saltato\./);
    await userEvent.type(screen.getByLabelText("Peso (kg)"), "71,5");
    await userEvent.click(screen.getAllByRole("button", { name: "Salva" })[0] as HTMLElement);
    await screen.findByText(/Pesata salvata\./);
    expect((await skips(test)).size).toBe(0);
    expect((await weights(test)).map((r) => r.weighIn.weightKg)).toEqual([71.5]);
  });

  it("does not offer to skip a day that already has a weight", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72);
    await openRoute("/checkin", test);
    await screen.findByText("72 kg");
    expect(screen.queryByRole("button", { name: "Salta oggi" })).toBeNull();
  });
});

describe("Check-in: wellness", () => {
  it("saves sleep and resting heart rate without a weight, as typed by the person", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await userEvent.type(await screen.findByLabelText("Sonno (ore)"), "7,5");
    await userEvent.type(screen.getByLabelText("FC a riposo (bpm)"), "52");
    await userEvent.click(screen.getAllByRole("button", { name: "Salva" })[0] as HTMLElement);
    await screen.findByText(/Benessere salvato\./);
    expect(await weights(test)).toEqual([]);
    const [day, ...rest] = await wellness(test);
    expect(rest).toEqual([]);
    if (day === undefined || !day.ok) throw new Error("expected a record");
    expect(day.value.sleepMinutes).toMatchObject({ value: 450, source: "user", provenance: "user" });
    expect(day.value.restingHeartRate).toMatchObject({ value: 52, source: "user" });
    expect(day.value.waterMl).toBeUndefined();

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByText(/tutto com'era prima/);
    expect(await wellness(test)).toEqual([]);
  });

  it("an invalid value is explained and nothing is saved", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await userEvent.type(await screen.findByLabelText("Sonno (ore)"), "30");
    await userEvent.click(screen.getAllByRole("button", { name: "Salva" })[0] as HTMLElement);
    expect(await screen.findByText(/Valore non valido/)).toBeTruthy();
    expect(await wellness(test)).toEqual([]);
  });

  it("shows what intervals.icu recorded for the day and where it comes from", async () => {
    const test = await createTestRuntime();
    const made = createDailyWellness({ id: "00000000-0000-4000-8000-0000000000aa", day: today(), restingHeartRate: { value: 49, source: "intervals" } });
    if (!made.ok) throw new Error(made.error);
    await putRecord(test.runtime.data.ctx, { collection: "daily_wellness", id: made.value.id }, dailyWellnessToData(made.value));
    await openRoute("/checkin", test);
    const field = (await screen.findByLabelText("FC a riposo (bpm)")) as HTMLInputElement;
    expect(field.value).toBe("49");
    expect(screen.getByText("Da intervals.icu (misurato)")).toBeTruthy();
  });
});
