import { supplementFromData, supplementIntakeFromData, supplementIntakeToData, supplementToData } from "@sinew/data";
import { createSupplement, stockLeft, type SupplementInput } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, must, NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";

/*
  Synthetic Monday 2 Nov 2026, 12:00. Creatine at 08:00 and after lunch (13:00 with the default meal times), Vitamin D at 08:00 with 3 doses left
  (one a day: low), Omega 3 paused. Expected values are written by hand.
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ID = { creatine: uuid(101), vitd: uuid(102), omega: uuid(103) } as const;

async function seedSupplements(test: TestRuntime): Promise<void> {
  const make = (input: SupplementInput) => supplementToData(must(createSupplement(input)));
  await put(test, "supplements", ID.creatine, make({ id: ID.creatine, name: "Creatina", dose: "5 g", times: ["08:00", "~l+"], stock: 40 }));
  await put(test, "supplements", ID.vitd, make({ id: ID.vitd, name: "Vitamina D", dose: "2000 UI", times: ["08:00"], stock: 3, withFood: true }));
  await put(test, "supplements", ID.omega, make({ id: ID.omega, name: "Omega 3", times: ["~d"], active: false }));
}

/** The doses left as every screen works them out: the counted stock minus the ticks since the count (SNW-1173). */
const stockOf = async (test: TestRuntime, id: string): Promise<number | undefined> => {
  const row = await test.runtime.data.store.get({ collection: "supplements", id });
  const read = supplementFromData(row?.data);
  if (!read.ok) return undefined;
  const ticks = (await test.runtime.data.store.list("supplement_intakes")).flatMap((r) => {
    const i = supplementIntakeFromData(r.data);
    return i.ok ? [i.value] : [];
  });
  return stockLeft(read.value, ticks);
};
const intakes = async (test: TestRuntime) => (await test.runtime.data.store.list("supplement_intakes")).map((r) => r.data as Record<string, unknown>);

const rowOf = (name: string, clock: string): HTMLElement => {
  const section = screen.getByRole("region", { name: new RegExp(clock) });
  const li = within(section).getByText(name).closest("li");
  if (li === null) throw new Error(`no row ${name} at ${clock}`);
  return li;
};

describe("Supplements screen", () => {
  it("lists the doses of the day by time, with the meal token resolved and the status of each", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements", test);
    await screen.findByRole("region", { name: /^08:00/ });
    expect(screen.getByRole("region", { name: "13:00 · Dopo pranzo" })).toBeTruthy();
    // 12:00 is four hours after 08:00: late; 13:00 has not come. The paused Omega 3 is not listed as a dose.
    expect(rowOf("Creatina", "08:00").textContent).toMatch(/In ritardo/);
    expect(rowOf("Creatina", "13:00").textContent).not.toMatch(/In ritardo/);
    expect(rowOf("Vitamina D", "08:00").textContent).toMatch(/2000 UI · Con cibo/);
    expect(screen.queryByRole("region", { name: /20:/ })).toBeNull();
    // Three doses of Vitamin D at one a day: low, said in days.
    expect(rowOf("Vitamina D", "08:00").textContent).toMatch(/Scorta bassa: circa 3 giorni/);
    expect(rowOf("Creatina", "08:00").textContent).not.toMatch(/Scorta bassa/);
  });

  it("says the meal times are examples until the person sets theirs, and «after lunch» then follows the new lunch (SNW-1101, SNW-1175)", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements?sheet=times", test);
    expect(await screen.findByText(/orari di esempio \(colazione 07:30, pranzo 12:30/)).toBeTruthy();
    const lunch = await screen.findByLabelText("Pranzo");
    await userEvent.clear(lunch);
    await userEvent.type(lunch, "14:00");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("meal_times")).filter((r) => !r.deleted)).toHaveLength(1));
    expect(await screen.findByRole("region", { name: "14:30 · Dopo pranzo" })).toBeTruthy();
    expect(screen.getByText(/usano i tuoi orari soliti dei pasti: colazione 07:30, pranzo 14:00/)).toBeTruthy();
  });

  it("says how many days in a row every dose was taken, from two days on (SNW-1172)", async () => {
    const test = await createTestRuntime();
    await put(test, "supplements", ID.vitd, supplementToData(must(createSupplement({ id: ID.vitd, name: "Vitamina D", times: ["08:00"], since: "2026-10-30" as never }))));
    for (const [n, day] of [[1, "2026-11-01"], [2, "2026-10-31"]] as const) await put(test, "supplement_intakes", uuid(200 + n), supplementIntakeToData({ id: uuid(200 + n), supplementId: ID.vitd, day: day as never, slot: "08:00", takenAt: "08:05" }));
    await open("/checkin/supplements", test);
    expect(await screen.findByText("2 giorni di fila con tutte le dosi prese.")).toBeTruthy();
  });

  it("refuses a day out of order and keeps what was stored", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements?sheet=times", test);
    const lunch = await screen.findByLabelText("Pranzo");
    await userEvent.clear(lunch);
    await userEvent.type(lunch, "06:00");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(await test.runtime.data.store.list("meal_times")).toEqual([]);
  });

  it("a tick does not rewrite the supplement: the stock is worked out from the ticks, so two devices cannot lose a dose (SNW-1173)", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements", test);
    await screen.findByRole("region", { name: /^08:00/ });
    await userEvent.click(screen.getByRole("button", { name: "Segna preso: Creatina, 08:00" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(1));
    // A supplement counted by an older version gets its count day at the first tick, with the number it had.
    const row = (await test.runtime.data.store.get({ collection: "supplements", id: ID.creatine }))?.data as Record<string, unknown>;
    expect(row).toMatchObject({ stock: 40, stockCountedOn: "2026-11-02" });
    expect(await stockOf(test, ID.creatine)).toBe(39);
    // A second tick of another dose does not touch the definition again.
    const before = (await test.runtime.data.store.get({ collection: "supplements", id: ID.creatine }))?.hlc;
    await userEvent.click(screen.getByRole("button", { name: "Segna preso: Creatina, 13:00" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(2));
    expect((await test.runtime.data.store.get({ collection: "supplements", id: ID.creatine }))?.hlc).toEqual(before);
    expect(await stockOf(test, ID.creatine)).toBe(38);
  });

  it("ticks a dose with one tap (clock time, stock one less) and takes it back (stock back, tick gone)", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements", test);
    await screen.findByRole("region", { name: /^08:00/ });
    await userEvent.click(screen.getByRole("button", { name: "Segna preso: Vitamina D, 08:00" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(1));
    expect((await intakes(test))[0]).toMatchObject({ supplementId: ID.vitd, day: "2026-11-02", slot: "08:00", takenAt: "12:00" });
    expect(await stockOf(test, ID.vitd)).toBe(2);
    await waitFor(() => expect(rowOf("Vitamina D", "08:00").textContent).toMatch(/Preso alle 12:00/));
    await userEvent.click(screen.getByRole("button", { name: "Annulla preso: Vitamina D, 08:00" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(0));
    expect(await stockOf(test, ID.vitd)).toBe(3);
  });

  it("takes everything due at the same time with one tap, and the snackbar undoes it", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements", test);
    await screen.findByRole("region", { name: /^08:00/ });
    await userEvent.click(screen.getByRole("button", { name: "Prendi tutti: integratori delle 08:00" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(2));
    expect(await stockOf(test, ID.creatine)).toBe(39);
    expect(await stockOf(test, ID.vitd)).toBe(2);
    // The group of 13:00 has one dose: no «take all» there.
    expect(screen.queryByRole("button", { name: "Prendi tutti: integratori delle 13:00" })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await intakes(test)).toHaveLength(0));
    expect(await stockOf(test, ID.creatine)).toBe(40);
    expect(await stockOf(test, ID.vitd)).toBe(3);
  });

  it("never counts the same dose twice, even when the tick already exists with another id (an import)", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await put(test, "supplement_intakes", uuid(900), supplementIntakeToData({ id: uuid(900), supplementId: ID.vitd, day: day("2026-11-02"), slot: "08:00", takenAt: "08:05" }));
    await open("/checkin/supplements", test);
    await waitFor(() => expect(rowOf("Vitamina D", "08:00").textContent).toMatch(/Preso alle 08:05/));
    expect(screen.queryByRole("button", { name: "Segna preso: Vitamina D, 08:00" })).toBeNull();
  });

  it("creates a supplement in a sheet (meal moment, exact time, weekdays, stock) and shows it in the list", async () => {
    const test = await createTestRuntime();
    await open("/checkin/supplements", test);
    await userEvent.click(await screen.findByRole("link", { name: "Aggiungi il primo" }));
    const sheet = within(await screen.findByRole("dialog"));
    await userEvent.type(sheet.getByLabelText("Nome"), "Magnesio");
    await userEvent.type(sheet.getByLabelText("Dose"), "2 capsule");
    await userEvent.click(sheet.getByRole("button", { name: "Prima di dormire" }));
    await userEvent.type(sheet.getByLabelText("Orario preciso"), "9{Enter}");
    await userEvent.click(sheet.getByRole("button", { name: "Lun" }));
    await userEvent.type(sheet.getByLabelText("Scorta (dosi)"), "30");
    await userEvent.click(sheet.getByRole("button", { name: "Aggiungi" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("supplements")).toHaveLength(1));
    const saved = (await test.runtime.data.store.list("supplements"))[0]?.data as Record<string, unknown>;
    expect(saved).toMatchObject({ name: "Magnesio", dose: "2 capsule", times: ["09:00", "~bed"], days: [0], stock: 30, withFood: false, active: true, since: "2026-11-02" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("link", { name: "Modifica Magnesio" })).toBeTruthy();
  });

  it("says what is wrong instead of saving", async () => {
    const test = await createTestRuntime();
    await open("/checkin/supplements?sheet=new", test);
    const sheet = within(await screen.findByRole("dialog"));
    await userEvent.click(sheet.getByRole("button", { name: "Aggiungi" }));
    expect((await sheet.findByRole("alert")).textContent).toMatch(/Scrivi un nome/);
    await userEvent.type(sheet.getByLabelText("Nome"), "Zinco");
    await userEvent.click(sheet.getByRole("button", { name: "Aggiungi" }));
    expect((await sheet.findByRole("alert")).textContent).toMatch(/almeno un orario/);
    expect(await test.runtime.data.store.list("supplements")).toHaveLength(0);
  });

  it("edits a supplement, and deletes it in two steps keeping the past ticks, with an undo", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open(`/checkin/supplements?sheet=${ID.vitd}`, test);
    const sheet = within(await screen.findByRole("dialog"));
    const stock = sheet.getByLabelText("Scorta (dosi)");
    await userEvent.clear(stock);
    await userEvent.type(stock, "12");
    await userEvent.click(sheet.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(await stockOf(test, ID.vitd)).toBe(12));

    await userEvent.click(await screen.findByRole("link", { name: "Modifica Vitamina D" }));
    const again = within(await screen.findByRole("dialog"));
    await userEvent.click(again.getByRole("button", { name: "Elimina" }));
    expect(await test.runtime.data.store.list("supplements")).toHaveLength(3);
    await userEvent.click(again.getByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("supplements")).toHaveLength(2));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("supplements")).toHaveLength(3));
  });

  it("shows the adherence of the last 7 days as taken over due, and never a zero for «nothing due»", async () => {
    const test = await createTestRuntime();
    await open("/checkin/supplements", test);
    expect(await screen.findByText("Nessun integratore")).toBeTruthy();
    await seedSupplements(test);
    // Without a start day every past day counts: 6 days x 3 doses (Creatine twice, Vitamin D once) + the two 08:00 doses of today (13:00 has not come).
    await waitFor(() => expect(screen.getByText("0 dosi prese su 20 previste")).toBeTruthy());
  });

  it("is in English too", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/checkin/supplements", test, "en");
    expect(await screen.findByRole("region", { name: "13:00 · After lunch" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark as taken: Creatina, 13:00" })).toBeTruthy();
  });
});

describe("the quiet rows", () => {
  it("Today lists the doses still to take by time in its reminders (not as a count), and Check-in says the count once and leads to the screen", async () => {
    const test = await createTestRuntime();
    await seedSupplements(test);
    await open("/", test);
    const card = await screen.findByRole("region", { name: "Promemoria" });
    expect(within(card).getByRole("button", { name: "Segna preso: Creatina, Vitamina D, 08:00" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Segna preso: Creatina, 13:00" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Integratori" }).getAttribute("href")).toBe("/checkin/supplements");
    cleanup();
    await open("/checkin", test);
    expect(await screen.findByRole("link", { name: "Integratori: 3 da prendere" })).toBeTruthy();
  });

  it("Today says nothing when no supplement exists; Check-in invites to add the first", async () => {
    const test = await createTestRuntime();
    await open("/", test);
    await screen.findByRole("heading", { level: 1, name: "Oggi" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("link", { name: /Integratori/ })).toBeNull();
    cleanup();
    await open("/checkin", test);
    expect(await screen.findByRole("link", { name: "Aggiungi i tuoi integratori" })).toBeTruthy();
  });
});
