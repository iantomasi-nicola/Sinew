import { scaleMeasurementFromData, weighInFromData } from "@sinew/data";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { SCALE_KEY_SECRET, SCALE_MAC_SECRET } from "./credentials";
import { createFakePort, FRAME_250, FRAME_WEIGHT, MORNING, openScale, saveSyntheticSecrets, SYNTHETIC_KEY, SYNTHETIC_MAC } from "./test-support";

beforeEach(() => localStorage.clear());

const emit = (port: ReturnType<typeof createFakePort>, data: Uint8Array, atMs: number): void => {
  act(() => port.emit(data, atMs));
};

describe("/settings/scale: the key", () => {
  it("without a key shows the form, refuses a bad key and says what it expects", async () => {
    const test = await createTestRuntime();
    await openScale(test, createFakePort());
    expect(await screen.findByLabelText(/Chiave \(32/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cerca la bilancia" })).toBeNull();
    await userEvent.type(screen.getByLabelText(/Chiave \(32/), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva la chiave" }));
    expect(await screen.findByText(/32 caratteri esadecimali \(0-9/)).toBeTruthy();
    expect((await test.runtime.data.store.secrets())[SCALE_KEY_SECRET]).toBeUndefined();
  });

  it("the field is masked; saved, the key goes to the device secrets only and is never shown again", async () => {
    const test = await createTestRuntime();
    const { container } = await openScale(test, createFakePort());
    const field = await screen.findByLabelText(/Chiave \(32/);
    expect(field.getAttribute("type")).toBe("password");
    await userEvent.type(field, SYNTHETIC_KEY);
    await userEvent.type(screen.getByLabelText(/Indirizzo MAC/), "A4:C1:38:11:22:33");
    await userEvent.click(screen.getByRole("button", { name: "Salva la chiave" }));
    expect(await screen.findByText("Salvata (nascosta)")).toBeTruthy();
    const secrets = await test.runtime.data.store.secrets();
    expect(secrets[SCALE_KEY_SECRET]).toBe(SYNTHETIC_KEY);
    expect(secrets[SCALE_MAC_SECRET]).toBe(SYNTHETIC_MAC);
    expect(container.textContent).not.toContain(SYNTHETIC_KEY);
    expect(screen.getByText("A4:C1:38:11:22:33")).toBeTruthy();
    // No record of any collection holds it.
    for (const name of ["weigh_ins", "settings", "profile"]) {
      expect(JSON.stringify(await test.runtime.data.store.list(name))).not.toContain(SYNTHETIC_KEY);
    }
  });

  it("with the key saved the section is folded to one line (closed until opened); without a key it is the open form", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    await openScale(test, createFakePort());
    const summary = await screen.findByText("Chiave della bilancia");
    const folded = summary.closest("details");
    expect(folded).not.toBeNull();
    expect(folded?.hasAttribute("open")).toBe(false);
    expect(screen.queryByLabelText(/Chiave \(32/)).toBeNull();
  });

  it("«Cancella la chiave» asks first, then removes the key and the MAC from the device", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    await openScale(test, createFakePort());
    await userEvent.click(await screen.findByRole("button", { name: "Cancella la chiave" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancella" }));
    await waitFor(async () => expect(await test.runtime.data.store.secrets()).toEqual({}));
    expect(await screen.findByLabelText(/Chiave \(32/)).toBeTruthy();
  });
});

describe("/settings/scale: listening", () => {
  it("«Dove trovo la chiave?» is closed by default and gives the safe steps and warnings, with no link and no credential field", async () => {
    const test = await createTestRuntime();
    const { container } = await openScale(test, createFakePort());
    const toggle = await screen.findByText(/Dove trovo la chiave/);
    const details = toggle.closest("details");
    expect(details?.open).toBe(false);
    await userEvent.click(toggle);
    expect(details?.open).toBe(true);
    expect(await screen.findByText(/non ti chiede mai l'account Xiaomi/)).toBeTruthy();
    expect(screen.getByText(/BLE KEY/)).toBeTruthy();
    expect(screen.getByText(/Mai estrattori online/)).toBeTruthy();
    expect(screen.queryByText(/non è ancora verificato/)).toBeNull();
    expect(container.querySelectorAll("a[href*='http']").length).toBe(0);
    expect(screen.queryByLabelText(/password|e-mail/i)).toBeNull();
  });

  it("a browser without Web Bluetooth gets a plain message and no button", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    await openScale(test, createFakePort({ supported: false }));
    expect(await screen.findByText(/non ha il Bluetooth sul web/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cerca la bilancia" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["denied", /Permesso Bluetooth negato/],
    ["cancelled", /Nessuna bilancia scelta/],
    ["failed", /Non riesco ad ascoltare il Bluetooth/],
  ] as const)("start failing with %s is said in words, and the button is there to try again", async (failure, text) => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    await openScale(test, createFakePort({ failure }));
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cerca la bilancia" })).toBeTruthy();
  });

  it("listens, shows the weight with its provenance, completes with the second frame, saves a scale weigh-in and can undo", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    expect(await screen.findByText(/In ascolto/)).toBeTruthy();

    emit(port, FRAME_WEIGHT, MORNING);
    expect(await screen.findByText("Misurato (bilancia)")).toBeTruthy();
    const weight = screen.getByText("Peso").closest("dl");
    expect(weight?.textContent).toContain("70,3");
    // The 250 kHz impedance has not arrived: it is a dash, not a zero.
    const i250 = screen.getByText("Impedenza 250 kHz").closest("dl");
    expect(i250?.textContent).toContain("–");
    expect(i250?.textContent).not.toMatch(/\b0\b/);
    expect(screen.getByText(/Per ora manca qualcosa/)).toBeTruthy();

    emit(port, FRAME_250, MORNING + 2_000);
    expect(await screen.findByText(/Peso e impedenza a due frequenze ricevuti/)).toBeTruthy();
    expect(screen.getByText("Impedenza 250 kHz").closest("dl")?.textContent).toContain("401,1");
    expect(screen.getByText(/Si salvano il peso nel check-in e la misura grezza/)).toBeTruthy();
    // 07:30: the protocol switch starts on (morning); the person can turn it off.
    expect(screen.getByRole("switch", { name: /In protocollo/ }).getAttribute("aria-checked")).toBe("true");

    await userEvent.click(screen.getByRole("button", { name: "Salva il peso" }));
    expect(await screen.findByText("Peso salvato nel check-in.")).toBeTruthy();
    const records = await test.runtime.data.store.list("weigh_ins");
    expect(records).toHaveLength(1);
    const made = weighInFromData(records[0]?.data);
    expect(made.ok && made.value).toMatchObject({ day: "2026-11-10", weightKg: 70.3, source: "scale" });
    const raw = await test.runtime.data.store.list("scale_measurements");
    expect(raw).toHaveLength(1);
    const measured = scaleMeasurementFromData(raw[0]?.data);
    expect(measured.ok && measured.value).toMatchObject({ day: "2026-11-10", minuteOfDay: 450, weightKg: 70.3, impedance50kHzOhm: 512.3, impedance250kHzOhm: 401.1, standard: true, complete: true });
    expect(raw[0]?.data).toMatchObject({ provenance: "measured" });
    expect(screen.queryByText("Misurato (bilancia)")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByText("Pesata annullata.")).toBeTruthy();
    expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(0);
    expect((await test.runtime.data.store.list("scale_measurements")).filter((r) => !r.deleted)).toHaveLength(0);
  });

  it("an evening weighing starts out of protocol, and is saved so (it stays visible, out of the estimate)", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    const evening = MORNING + 12 * 3_600_000;
    emit(port, FRAME_WEIGHT, evening);
    const toggle = await screen.findByRole("switch", { name: /In protocollo/ });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: "Salva il peso" }));
    await screen.findByText("Peso salvato nel check-in.");
    const raw = await test.runtime.data.store.list("scale_measurements");
    const measured = scaleMeasurementFromData(raw[0]?.data);
    expect(measured.ok && measured.value).toMatchObject({ standard: false, minuteOfDay: 1170 });
  });

  it("the same weighing arriving again is saved once (idempotent by its start), and says so", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    await screen.findByText(/In ascolto/);
    emit(port, FRAME_WEIGHT, MORNING);
    await userEvent.click(await screen.findByRole("button", { name: "Salva il peso" }));
    await screen.findByText("Peso salvato nel check-in.");
    // The scale repeats the same packet in the same minute: the reading comes back, but its record already exists.
    emit(port, FRAME_WEIGHT, MORNING);
    expect(await screen.findByText("Questa pesata è già salvata.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Salva il peso" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(1);
  });

  it("a packet that does not decrypt shows the reason and no weight; «Scarta» clears a reading", async () => {
    const test = await createTestRuntime();
    await test.runtime.data.store.setSecret(SCALE_KEY_SECRET, "ffeeddccbbaa99887766554433221100");
    await test.runtime.data.store.setSecret(SCALE_MAC_SECRET, SYNTHETIC_MAC);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    emit(port, FRAME_WEIGHT, MORNING);
    expect(await screen.findByText(/non decifrabile: la chiave o il MAC non corrispondono/)).toBeTruthy();
    expect(screen.queryByText("Misurato (bilancia)")).toBeNull();
  });

  it("without the MAC, an encrypted packet asks for it", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test, false);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    emit(port, FRAME_WEIGHT, MORNING);
    expect(await screen.findByText(/inseriscilo \(MAC\)/)).toBeTruthy();
  });

  it("discarding a reading clears it, and stopping releases the radio", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    const port = createFakePort();
    await openScale(test, port);
    await userEvent.click(await screen.findByRole("button", { name: "Cerca la bilancia" }));
    emit(port, FRAME_WEIGHT, MORNING);
    const card = (await screen.findByText("Misurato (bilancia)")).closest("div") as HTMLElement;
    expect(within(card).getByText("Peso")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Scarta" }));
    expect(screen.queryByText("Misurato (bilancia)")).toBeNull();
    expect(await test.runtime.data.store.list("weigh_ins")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Interrompi" }));
    expect(port.stopped()).toBe(true);
    expect(screen.getByRole("button", { name: "Cerca la bilancia" })).toBeTruthy();
  });

  it("is in English too", async () => {
    const test = await createTestRuntime();
    await saveSyntheticSecrets(test);
    const port = createFakePort();
    await openScale(test, port, "en");
    await userEvent.click(await screen.findByRole("button", { name: "Look for the scale" }));
    emit(port, FRAME_WEIGHT, MORNING);
    expect(await screen.findByText("Measured (scale)")).toBeTruthy();
    expect(screen.getByText("Weight").closest("dl")?.textContent).toContain("70.3");
  });
});

describe("/settings", () => {
  it("has a closed Scale section that opens the screen", async () => {
    const test = await createTestRuntime();
    await openScale(test, createFakePort(), "it", "/settings");
    await userEvent.click(await screen.findByText("Bilancia"));
    expect(screen.getByRole("link", { name: "Apri la bilancia" }).getAttribute("href")).toBe("/settings/scale");
  });
});
