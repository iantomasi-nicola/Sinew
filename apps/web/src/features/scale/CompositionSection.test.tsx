import {
  BODY_COMPOSITION_REFERENCES_COLLECTION,
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  findBodyCompositionReferences,
  findBodyCompositionSettings,
  putRecord,
  scaleMeasurementToData,
} from "@sinew/data";
import { createScaleMeasurement, type IsoDate } from "@sinew/domain";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { PROFILE_COLLECTION, PROFILE_ID, profileToData } from "../progress/profile";
import { SCALE_MEASUREMENTS_COLLECTION } from "./record";
import { createFakePort, openScale } from "./test-support";

/* Synthetic profile and mornings only (72 kg, 500 ohm on average, 30 years, 178 cm): no data of a real person. */

beforeEach(() => localStorage.clear());

const UUID = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

async function seed(test: TestRuntime, { profile = true } = {}): Promise<void> {
  const ctx = test.runtime.data.ctx;
  if (profile) await putRecord(ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData({ sex: "male", birthDate: "1996-05-01" as IsoDate, heightCm: 178 }));
  const mornings = [["2026-11-08", 71.6, 510], ["2026-11-09", 72.4, 490], ["2026-11-10", 72, 500]] as const;
  for (const [i, [day, weightKg, z]] of mornings.entries()) {
    const made = createScaleMeasurement({ id: UUID(i + 1), day: day as IsoDate, minuteOfDay: 430, weightKg, impedance50kHzOhm: z, impedance250kHzOhm: z - 90, standard: true });
    if (!made.ok) throw new Error(made.error);
    await putRecord(ctx, { collection: SCALE_MEASUREMENTS_COLLECTION, id: made.value.id }, scaleMeasurementToData(made.value));
  }
}

const card = async (): Promise<HTMLElement> => (await screen.findByRole("heading", { name: "Composizione corporea" })).closest("section") as HTMLElement;

describe("/settings/scale: body composition estimate", () => {
  it("is off by default and says why; nothing is computed", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    const section = await card();
    expect(within(section).getByRole("switch", { name: "Stima dall'impedenza" }).getAttribute("aria-checked")).toBe("false");
    expect(within(section).getByText(/Nessuna equazione è validata per una bilancia piede-piede/)).toBeTruthy();
    expect(within(section).queryByText("Massa magra")).toBeNull();
  });

  it("turned on without a profile, asks for it with a link", async () => {
    const test = await createTestRuntime();
    await seed(test, { profile: false });
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    expect(await screen.findByText(/servono sesso, data di nascita e altezza/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Completa il profilo" }).getAttribute("href")).toBe("/energy/profile");
    const stored = findBodyCompositionSettings(await test.runtime.data.store.list(BODY_COMPOSITION_SETTINGS_COLLECTION));
    expect(stored).toEqual({ status: "ok", settings: { estimateEnabled: true, references: [] } });
  });

  it("turned on, shows the range between the equations with its margin, low confidence and the mornings behind it", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    const section = await card();
    expect(await within(section).findByText("Stimato · confidenza bassa")).toBeTruthy();
    const ffm = within(section).getByText("Massa magra").closest("dl");
    expect(ffm?.textContent).toContain("56,8–61,7");
    expect(ffm?.textContent).toContain("± 5,2 kg");
    expect(within(section).getByText("Grasso").closest("dl")?.textContent).toContain("14,3–21,1");
    expect(within(section).getByText(/Media di 3 pesate in protocollo/)).toBeTruthy();
    expect(within(section).getByText(/Non cambia dispendio né obiettivi/)).toBeTruthy();
    // «How it is computed» is closed by default.
    expect(within(section).getByText("Come è calcolato").closest("details")?.hasAttribute("open")).toBe(false);
  });

  async function addReference(day: string, fat: string, source: string): Promise<void> {
    const dayField = screen.getByLabelText("Giorno della misura");
    await userEvent.clear(dayField);
    await userEvent.type(dayField, day);
    const fatField = screen.getByLabelText("Grasso misurato (%)");
    await userEvent.clear(fatField);
    await userEvent.type(fatField, fat);
    await userEvent.click(screen.getByRole("radio", { name: source }));
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi il riferimento" }));
  }

  it("references are added with their source, checked, compared with the mornings around them and shift the estimate", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    await userEvent.click(await screen.findByText("Riferimenti esterni"));
    await userEvent.type(screen.getByLabelText("Grasso misurato (%)"), "99");
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi il riferimento" }));
    expect(await screen.findByText("Scegli il giorno della misura.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Giorno della misura"), "2026-11-09");
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi il riferimento" }));
    expect(await screen.findByText("Scrivi una percentuale tra 2 e 70.")).toBeTruthy();
    await addReference("2026-11-09", "15,0", "DXA");
    expect(await screen.findByText("Riferimento aggiunto.")).toBeTruthy();
    const calibrated = (await screen.findByText("Grasso calibrato")).closest("dl");
    // The reference days ARE the estimate's days here: calibrated, both equations give the reference.
    expect(calibrated?.textContent).toContain("15,0 %");
    expect(calibrated?.textContent).not.toContain("15,0–15,0");
    expect(calibrated?.textContent).toContain("Calibrato su DXA o plicometria");
    expect(screen.getByText(/da −0,7 a \+6,1 punti/)).toBeTruthy();
    expect(screen.queryByText(/proprietario/)).toBeNull();
    // A Xiaomi value next to the DXA one is listed but does not move the number.
    await addReference("2026-11-10", "12", "Xiaomi");
    const list = within(await screen.findByRole("list", { name: "Riferimenti salvati" }));
    expect(await list.findByText("Non usato: c'è un DXA o una plicometria")).toBeTruthy();
    expect(list.getByText("Usato nella correzione")).toBeTruthy();
    expect((await screen.findByText("Grasso calibrato")).closest("dl")?.textContent).toContain("15,0 %");
  });

  it("with only a Xiaomi value the tile says aligned, never calibrated, and why it is not more accurate", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    await userEvent.click(await screen.findByText("Riferimenti esterni"));
    await addReference("2026-11-09", "17", "Xiaomi");
    const tile = (await screen.findByText("Grasso allineato")).closest("dl");
    expect(tile?.textContent).toContain("Allineato a Xiaomi");
    expect(screen.queryByText("Grasso calibrato")).toBeNull();
    expect(screen.getByText(/non la rende più accurata, perché l'algoritmo di Xiaomi è proprietario/)).toBeTruthy();
  });

  it("a reference is deleted and brought back with Undo; the estimate follows", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    await userEvent.click(await screen.findByText("Riferimenti esterni"));
    await addReference("2026-11-09", "15", "DXA");
    await screen.findByText("Grasso calibrato");
    await userEvent.click(screen.getByRole("button", { name: /Elimina il riferimento DXA del/ }));
    expect(await screen.findByText("Riferimento eliminato.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Grasso calibrato")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByText("Riferimento ripristinato.")).toBeTruthy();
    expect(await screen.findByText("Grasso calibrato")).toBeTruthy();
    // Each reference is a record of its own (SNW-1302); the settings record keeps only the switch, in version 3.
    const stored = findBodyCompositionReferences([], await test.runtime.data.store.list(BODY_COMPOSITION_REFERENCES_COLLECTION));
    expect(stored.map((r) => [r.day, r.bodyFatPercent, r.source])).toEqual([["2026-11-09", 15, "dxa"]]);
    const record = (await test.runtime.data.store.list(BODY_COMPOSITION_SETTINGS_COLLECTION))[0];
    expect(record?.data).toEqual({ version: 3, estimateEnabled: true });
  });

  it("an older record that holds its references in a list is migrated into one record each, without losing any, on the first save (SNW-1302)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const old = [
      { id: "5e1f0000-0000-4000-8000-0000000000b2", day: "2026-11-01", bodyFatPercent: 14.5, source: "dxa" },
      { id: "5e1f0000-0000-4000-8000-0000000000b3", day: "2026-11-05", bodyFatPercent: 16, source: "xiaomi_app" },
    ];
    await putRecord(test.runtime.data.ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, { version: 2, estimateEnabled: true, references: old });
    await openScale(test, createFakePort());
    await userEvent.click(await screen.findByText("Riferimenti esterni"));
    await addReference("2026-11-09", "15", "DXA");
    await waitFor(async () => expect((await test.runtime.data.store.list(BODY_COMPOSITION_REFERENCES_COLLECTION)).length).toBe(3));
    const records = await test.runtime.data.store.list(BODY_COMPOSITION_REFERENCES_COLLECTION);
    expect(records.map((r) => r.id)).toEqual(expect.arrayContaining(old.map((r) => r.id)));
    expect((await test.runtime.data.store.list(BODY_COMPOSITION_SETTINGS_COLLECTION))[0]?.data).toEqual({ version: 3, estimateEnabled: true });
  });

  it("a single reference saved before the list existed (version 1, skinfolds) is still there and used", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await putRecord(test.runtime.data.ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, {
      estimateEnabled: true,
      reference: { day: "2026-11-09", bodyFatPercent: 15, method: "skinfolds" },
    });
    await openScale(test, createFakePort());
    const tile = (await screen.findByText("Grasso calibrato")).closest("dl");
    expect(tile?.textContent).toContain("15,0 %");
    await userEvent.click(await screen.findByText("Riferimenti esterni"));
    expect(within(screen.getByRole("list", { name: "Riferimenti salvati" })).getByText(/Plicometria · .*9 nov/)).toBeTruthy();
  });

  it("is in English too", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort(), "en");
    const section = (await screen.findByRole("heading", { name: "Body composition" })).closest("section") as HTMLElement;
    await userEvent.click(within(section).getByRole("switch", { name: "Estimate from impedance" }));
    expect((await within(section).findByText("Lean mass")).closest("dl")?.textContent).toContain("56.8–61.7");
  });
});
