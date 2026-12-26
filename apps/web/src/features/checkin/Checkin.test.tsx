import { addDays } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "./format";
import { openRoute, seedWeighIn } from "./test-render";
import { readWeighIns } from "./records";

// A fixed Wednesday: the day strip shows the week of the day shown, so on a Monday «yesterday» would not be in it.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 4, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());

async function stored(test: Awaited<ReturnType<typeof createTestRuntime>>) {
  return readWeighIns(await test.runtime.data.store.list("weigh_ins")).rows.map((r) => r.weighIn);
}

/** The first button of that name is the form's own: the history comes after it. */
const formButton = (name: string): HTMLElement => screen.getAllByRole("button", { name })[0] as HTMLElement;
/** The day strip's radio for a day (the strip opens on the week of the day shown). */
const dayRadio = (day: string): HTMLElement => {
  const radio = document.querySelector<HTMLElement>(`input[type="radio"][value="${day}"]`);
  if (radio === null) throw new Error(`no day ${day} in the strip`);
  return radio;
};
const findDayRadio = async (day: string): Promise<HTMLElement> => waitFor(() => dayRadio(day));
const weightField = (): HTMLInputElement => screen.getByLabelText("Peso (kg)");

describe("Check-in", () => {
  it("steps the weight by a tenth of a kilo with the buttons and the arrow keys, from the last weigh-in when the field is empty", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, addDays(today(), -1), 72.4);
    await openRoute("/checkin", test);
    await waitFor(() => expect(weightField().value).toBe("72,4"));
    await userEvent.click(screen.getByRole("button", { name: "Togli 0,1 kg" }));
    expect(weightField().value).toBe("72,3");
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi 0,1 kg" }));
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi 0,1 kg" }));
    expect(weightField().value).toBe("72,5");
    weightField().focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(weightField().value).toBe("72,3");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect((await stored(test)).some((w) => w.weightKg === 72.3 && w.day === today())).toBe(true));
  });

  it("marks a weigh-in as out of protocol, keeps it, and brings the mark back when it is opened again (SNW-314)", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await screen.findByText(/Ancora nessuna pesata/);
    await userEvent.type(weightField(), "73,1");
    await userEvent.click(screen.getByRole("switch", { name: /Non a digiuno o non al mattino/ }));
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/Pesata salvata\./)).toBeTruthy();
    expect((await stored(test))[0]).toMatchObject({ weightKg: 73.1, outOfProtocol: true });
    expect(await screen.findByText(/Fuori protocollo: non conta nella media/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: /Non a digiuno/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("types a weight, saves it, corrects it, deletes it and undoes the delete", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    expect(await screen.findByText(/Ancora nessuna pesata/)).toBeTruthy();

    await userEvent.type(weightField(), "72,4");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/Pesata salvata\./)).toBeTruthy();
    const [saved, ...none] = await stored(test);
    expect(none).toEqual([]);
    expect(saved).toMatchObject({ day: today(), weightKg: 72.4, source: "manual" });
    expect(await screen.findByText("72,4 kg")).toBeTruthy();

    // Correct: the same record is replaced, not a second one added.
    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "72.1");
    await userEvent.click(formButton("Correggi"));
    expect(await screen.findByText(/Pesata corretta\./)).toBeTruthy();
    const after = await stored(test);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: saved?.id, weightKg: 72.1, source: "manual" });

    // Delete, then undo.
    await userEvent.click(screen.getAllByRole("button", { name: "Elimina" })[0] as HTMLElement);
    expect(await screen.findByText(/Pesata eliminata\./)).toBeTruthy();
    expect(await stored(test)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByText(/tutto com'era prima/)).toBeTruthy();
    expect((await stored(test)).map((w) => w.weightKg)).toEqual([72.1]);
  });

  it("a past weigh-in is corrected by tapping its row (the day is the button), without a repeated «Correggi» on every row", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    expect(await screen.findByText(/Ancora nessuna pesata/)).toBeTruthy();
    await userEvent.type(weightField(), "72,4");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("72,4 kg")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Correggi" })).toHaveLength(1);
    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "71");
    await userEvent.click(screen.getByRole("button", { name: /^Correggi \S/ }));
    expect((weightField() as HTMLInputElement).value).toBe("72,4");
  });

  it("undoes a save that was just made", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await screen.findByLabelText("Peso (kg)");
    await userEvent.type(weightField(), "71");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Pesata salvata\./);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByText(/tutto com'era prima/);
    expect(await stored(test)).toEqual([]);
  });

  it("fills in the last weight so a normal morning is one tap, and shows the previous values", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, addDays(today(), -1), 72.6);
    await openRoute("/checkin", test);
    await screen.findByText("72,6 kg");
    expect(weightField().value).toBe("72,6");
    expect(screen.getByText(/Precompilato con l'ultima pesata/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Pesata salvata\./);
    const weights = (await stored(test)).map((w) => [w.day, w.weightKg]);
    expect(weights).toEqual([[addDays(today(), -1), 72.6], [today(), 72.6]]);
  });

  it("opens the weigh-in of another day for correction when the date is changed", async () => {
    const test = await createTestRuntime();
    const yesterday = addDays(today(), -1);
    await seedWeighIn(test, yesterday, 73, "scale", { note: "dopo la corsa" });
    await openRoute("/checkin", test);
    await screen.findByText("73 kg");
    await userEvent.click(dayRadio(yesterday));
    expect(weightField().value).toBe("73");
    expect((screen.getByLabelText("Nota") as HTMLInputElement).value).toBe("dopo la corsa");
    // Same number, new note: the reading is still the scale's.
    await userEvent.click(formButton("Correggi"));
    await screen.findByText(/Pesata corretta\./);
    expect((await stored(test))[0]).toMatchObject({ source: "scale", weightKg: 73 });
  });

  it("a weight typed over a scale reading becomes a typed weight", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 73, "scale");
    await openRoute("/checkin", test);
    await screen.findByText("73 kg");
    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "72,8");
    await userEvent.click(formButton("Correggi"));
    await screen.findByText(/Pesata corretta\./);
    expect((await stored(test))[0]).toMatchObject({ source: "manual", weightKg: 72.8 });
  });

  it("shows where every weight comes from, and a typed weight is never replaced by one from intervals.icu", async () => {
    const test = await createTestRuntime();
    await seedWeighIn(test, today(), 72.9, "intervals");
    await openRoute("/checkin", test);
    const row = (await screen.findByText("72,9 kg")).closest("li") as HTMLElement;
    expect(within(row).getByText("intervals.icu")).toBeTruthy();
    // «Measured» is said once for the whole history, not on every row.
    expect(within(row).queryByText(/Misurato/)).toBeNull();
    expect(screen.getAllByText(/Misurato/)).toHaveLength(1);
    // The import owns that reading: no correct or delete on it.
    expect(within(row).queryByRole("button")).toBeNull();
    expect(screen.getByText(/ha la precedenza/)).toBeTruthy();

    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "72,2");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Pesata salvata\./);
    // The intervals reading stays, untouched, and says the day counts with the typed one.
    expect((await stored(test)).map((w) => [w.source, w.weightKg])).toEqual([["intervals", 72.9], ["manual", 72.2]]);
    const intervalsRow = (await screen.findByText("72,9 kg")).closest("li") as HTMLElement;
    expect(within(intervalsRow).getByText(/conta con un'altra pesata/)).toBeTruthy();
    const typedRow = screen.getByText("72,2 kg").closest("li") as HTMLElement;
    expect(within(typedRow).getByText("Digitato")).toBeTruthy();
    expect(within(typedRow).queryByText(/conta con un'altra pesata/)).toBeNull();
  });

  it("explains a wrong value in words and saves nothing", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await screen.findByLabelText("Peso (kg)");
    await userEvent.type(weightField(), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/Scrivi il peso in kg/)).toBeTruthy();
    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "7,24");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/deve stare tra 20 e 400 kg/)).toBeTruthy();
    await userEvent.clear(weightField());
    await userEvent.type(weightField(), "72");
    await userEvent.type(screen.getByLabelText("Grasso corporeo (%)"), "130");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/percentuale maggiore di 0 e fino a 100/)).toBeTruthy();
    expect(await stored(test)).toEqual([]);
  });

  it("keeps what was typed when the screen is left before saving", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test);
    await screen.findByLabelText("Peso (kg)");
    await userEvent.type(weightField(), "70,3");
    await userEvent.type(screen.getByLabelText("Nota"), "a digiuno");
    cleanup();
    await openRoute("/checkin", test);
    await screen.findByLabelText("Peso (kg)");
    expect(weightField().value).toBe("70,3");
    expect((screen.getByLabelText("Nota") as HTMLInputElement).value).toBe("a digiuno");
    expect(screen.getByText(/Ho ripreso quello che stavi scrivendo/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Pesata salvata\./);
    cleanup();
    await openRoute("/checkin", test);
    await screen.findByLabelText("Peso (kg)");
    // Saved: the draft is gone, and the form opens the day's weigh-in.
    expect(screen.queryByText(/Ho ripreso/)).toBeNull();
    expect(weightField().value).toBe("70,3");
  });

  it("speaks English when the language is English", async () => {
    const test = await createTestRuntime();
    await openRoute("/checkin", test, "en");
    await userEvent.type(await screen.findByLabelText("Weight (kg)"), "72.4");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Weigh-in saved\./)).toBeTruthy();
    expect(await screen.findByText("72.4 kg")).toBeTruthy();
  });

  it("folds older weigh-ins into a closed section", async () => {
    const test = await createTestRuntime();
    for (let i = 1; i <= 9; i += 1) await seedWeighIn(test, addDays(today(), -i), 70 + i / 10);
    await openRoute("/checkin", test);
    const summary = await screen.findByText("Tutte le pesate (9)");
    expect((summary.closest("details") as HTMLDetailsElement).open).toBe(false);
  });

  it("opens on the day in ?date= (from the calendar), ignores a future day", async () => {
    const test = await createTestRuntime();
    const earlier = addDays(today(), -2);
    await openRoute(`/checkin?date=${earlier}`, test);
    expect(((await findDayRadio(earlier)) as HTMLInputElement).checked).toBe(true);
    cleanup();
    await openRoute(`/checkin?date=${addDays(today(), 5)}`, test);
    expect(((await findDayRadio(today())) as HTMLInputElement).checked).toBe(true);
  });
});
