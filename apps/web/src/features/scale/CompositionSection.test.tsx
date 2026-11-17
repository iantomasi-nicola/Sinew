import { BODY_COMPOSITION_SETTINGS_COLLECTION, findBodyCompositionSettings, putRecord, scaleMeasurementToData } from "@sinew/data";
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
    expect(stored).toEqual({ status: "ok", settings: { estimateEnabled: true } });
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

  it("an external reference is saved, compared with the mornings around it and shifts the estimate; it can be removed", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await openScale(test, createFakePort());
    await userEvent.click(within(await card()).getByRole("switch", { name: "Stima dall'impedenza" }));
    await userEvent.click(await screen.findByText("Riferimento esterno"));
    await userEvent.type(screen.getByLabelText("Grasso misurato (%)"), "99");
    await userEvent.click(screen.getByRole("button", { name: "Salva il riferimento" }));
    expect(await screen.findByText("Scegli il giorno della misura.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Giorno della misura"), "2026-11-09");
    await userEvent.click(screen.getByRole("button", { name: "Salva il riferimento" }));
    expect(await screen.findByText("Scrivi una percentuale tra 2 e 70.")).toBeTruthy();
    await userEvent.clear(screen.getByLabelText("Grasso misurato (%)"));
    await userEvent.type(screen.getByLabelText("Grasso misurato (%)"), "15,0");
    await userEvent.click(screen.getByRole("button", { name: "Salva il riferimento" }));
    expect(await screen.findByText("Riferimento salvato.")).toBeTruthy();
    const calibrated = (await screen.findByText("Grasso corretto")).closest("dl");
    // The reference days ARE the estimate's days here: corrected, both equations give the reference.
    expect(calibrated?.textContent).toContain("15,0 %");
    expect(calibrated?.textContent).not.toContain("15,0–15,0");
    expect(calibrated?.textContent).toMatch(/DXA, .*9 nov/);
    expect(screen.getByText(/da −0,7 a \+6,1 punti/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Togli il riferimento" }));
    expect(await screen.findByText("Riferimento tolto.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Grasso corretto")).toBeNull());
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
