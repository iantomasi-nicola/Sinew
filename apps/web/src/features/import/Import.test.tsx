import { exportBackup, quarantineId } from "@sinew/data";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAKE_KEY, MARKER, syntheticBackup } from "../../test-support/legacy-backup";
import { open } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { ReportSchema } from "./report";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const file = (text: string, name = "engine-backup-2026-10-05.json"): File => new File([text], name, { type: "application/json" });
const pick = async (f: File) => userEvent.upload(await screen.findByLabelText("Scegli il file di backup", { selector: "input" }), f);
const backupText = (): string => JSON.stringify(syntheticBackup());

/** The value shown beside a label in a list of facts. */
const fact = (label: string): string => (screen.getByText(label).nextElementSibling as HTMLElement).textContent ?? "";

async function toPreview(test: Awaited<ReturnType<typeof createTestRuntime>>) {
  const router = await open("/import", test);
  await pick(file(backupText()));
  await screen.findByRole("heading", { level: 1, name: "Importa da Engine" });
  await screen.findByText("Record da importare");
  return router;
}

describe("Import: choose the file", () => {
  it("explains that the file stays on the device and never touches the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const test = await createTestRuntime();
    await open("/import", test);
    expect(screen.getByText(/non viene mai inviato in rete/)).toBeTruthy();
    await pick(file(backupText()));
    await screen.findByText("Record da importare");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a file that is not JSON, one that is not Engine and one from the future, and writes nothing", async () => {
    const test = await createTestRuntime();
    const router = await open("/import", test);
    await pick(file("this is { not json"));
    expect(await screen.findByText(/Il file non è un JSON valido\./)).toBeTruthy();
    expect(screen.getByText(/Non è stato scritto nulla\./)).toBeTruthy();
    await pick(file(JSON.stringify({ hello: 1 })));
    expect(await screen.findByText(/Non sembra un backup di Engine\./)).toBeTruthy();
    await pick(file(JSON.stringify({ ...syntheticBackup(), version: 99 })));
    expect(await screen.findByText(/Questo backup è più recente delle versioni che so leggere\./)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/import");
    expect(await test.store.list("foods")).toEqual([]);
  });

  it("sends a step opened without a file back to the start, with a reason", async () => {
    const test = await createTestRuntime();
    for (const path of ["/import/preview", "/import/confirm", "/import/report"]) {
      const router = await open(path, test);
      await waitFor(() => expect(router.state.location.pathname).toBe("/import"));
      expect(await screen.findByText("Per sicurezza il file non viene ricordato: scegli di nuovo il file.")).toBeTruthy();
      cleanup();
    }
  });
});

describe("Import: preview", () => {
  it("counts by collection (worked out by hand), groups the quarantine with reasons and shows the parity", async () => {
    const test = await createTestRuntime();
    const router = await toPreview(test);
    expect(router.state.location.pathname).toBe("/import/preview");
    // 2 foods, 1 recipe, 4 plan items (one is a free treat), 2 meal log, 1 opening stock, 1 weigh-in, 1 goal = 12
    expect(screen.getByText("12 in totale")).toBeTruthy();
    const records = screen.getByRole("list", { name: "Record da importare" });
    expect(within(records).getByText("Alimenti").closest("li")?.textContent).toMatch(/2$/);
    expect(within(records).getByText("Voci del piano").closest("li")?.textContent).toMatch(/4$/);
    expect(within(records).queryByText("Prezzi")).toBeNull();
    // 3 quarantined: half recipe, weight without origin, settings (the quick add is now a free treat)
    expect(screen.getByText("Ricetta con porzioni non intere")).toBeTruthy();
    expect(screen.queryByText("Voce rapida solo calorie, senza alimento")).toBeNull();
    expect(screen.getByText("Peso senza origine nota")).toBeTruthy();
    expect(screen.getByText("Altre impostazioni del vecchio Engine")).toBeTruthy();
    // recipes visible = 2, imported = 1; eaten = 2, meal log = 1; weights 2 vs 1; energy differs
    expect(screen.getByText(/controlli non quadrano/)).toBeTruthy();
    expect(screen.getByText("Ricette visibili = importate").closest("li")?.textContent).toMatch(/Engine 2, Sinew 1/);
    expect(screen.queryByText(/Giorni del piano con energia diversa/)).toBeNull();
    expect(await test.store.list("foods")).toEqual([]);
  });

  it("shows the Engine → Sinew comparison on request, with a reason for every difference and none unexplained", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    expect(screen.queryByText("Nessuna differenza senza spiegazione.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mostra il confronto" }));
    expect(await screen.findByText("Nessuna differenza senza spiegazione.")).toBeTruthy();
    expect(screen.getByText("Piano, per giorno")).toBeTruthy();
    expect(screen.getAllByText(/\d+ su \d+ uguali\./).length).toBeGreaterThan(0);
  });

  it("announces at the top that the file lists progress photos without their images, and how to get them", async () => {
    const test = await createTestRuntime();
    const backup = syntheticBackup() as unknown as { body: { photos: unknown[] } };
    backup.body.photos = [{ id: "ph1", day: "2026-10-01", view: "front" }, { id: "ph2", day: "2026-10-08", view: "front" }];
    const router = await open("/import", test);
    await pick(file(JSON.stringify(backup)));
    await screen.findByText("Record da importare");
    expect(router.state.location.pathname).toBe("/import/preview");
    expect(await screen.findByText("Foto dei progressi senza immagine")).toBeTruthy();
    expect(screen.getByText(/Il file elenca 2 foto ma non contiene le immagini/)).toBeTruthy();
  });

  it("when the check against the device fails it offers «Riprova» without choosing the file again", async () => {
    const test = await createTestRuntime();
    const store = test.runtime.data.ctx.store;
    const real = store.get.bind(store);
    let failed = false;
    vi.spyOn(store, "get").mockImplementation(async (key) => {
      if (key.collection === "foods" && !failed) {
        failed = true;
        throw new Error("disk");
      }
      return real(key);
    });
    await open("/import", test);
    await pick(file(backupText()));
    await screen.findByText("Record da importare");
    await userEvent.click(await screen.findByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("Nuovi")).toBeTruthy();
    expect(fact("Nuovi")).toBe("12");
  });

  it("compares with what the device holds: all new the first time, all already there after an import", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await waitFor(() => expect(fact("Nuovi")).toBe("12"));
    expect(fact("Già presenti")).toBe("0");
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    cleanup();
    await toPreview(test);
    await waitFor(() => expect(fact("Già presenti")).toBe("12"));
    expect(fact("Nuovi")).toBe("0");
  });

  it("lets the user take weights without an origin as typed by hand, and re-plans", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    expect(within(screen.getByRole("list", { name: "Record da importare" })).getByText("Pesate").closest("li")?.textContent).toMatch(/1$/);
    await userEvent.click(screen.getByRole("radio", { name: "Come manuali" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Record da importare" })).getByText("Pesate").closest("li")?.textContent).toMatch(/2$/));
    expect(screen.queryByText("Peso senza origine nota")).toBeNull();
  });

  it("declares the +5% tolerance on Engine's point target, lets the user change it, and says it again before confirming", async () => {
    const test = await createTestRuntime();
    await open("/import", test);
    const settings = { types: [{ id: "rest", name: "Rest", p: 126, c: 175, f: 70 }], schedule: {}, intensity: [], carbShare: 80 };
    await pick(file(JSON.stringify({ ...syntheticBackup(), settings })));
    await screen.findByText("Record da importare");
    expect(screen.getByText(/Engine dava un valore: lo uso come traguardo con tolleranza \+5%/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "+5%" })).toHaveProperty("checked", true);
    await userEvent.click(screen.getByRole("radio", { name: "+10%" }));
    await waitFor(() => expect(screen.getByText(/con tolleranza \+10%/)).toBeTruthy());
    await userEvent.click(screen.getByRole("radio", { name: "Esatto" }));
    await waitFor(() => expect(screen.getByText(/lo uso esatto, senza tolleranza/)).toBeTruthy());
    await userEvent.click(screen.getByRole("radio", { name: "+5%" }));
    await userEvent.click(await screen.findByRole("link", { name: "Continua" }));
    expect(await screen.findByText(/il valore di Engine come minimo e \+5% come massimo/)).toBeTruthy();
  });

  it("says so when the file is valid but holds nothing to import", async () => {
    const test = await createTestRuntime();
    await open("/import", test);
    await pick(file(JSON.stringify({ app: "Engine", version: 3, exported: "2026-10-05T08:00:00.000Z", foods: {}, recipes: {}, days: {} })));
    expect(await screen.findByText("Nel file non c'è nulla da importare")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Continua" })).toBeNull();
  });
});

describe("Import: confirm and result", () => {
  it("writes nothing until the explicit confirmation, then shows progress and the result", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    expect(await screen.findByRole("heading", { name: "Vuoi importare?" })).toBeTruthy();
    expect(await test.store.list("foods")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Importa 12 record" }));
    expect(await screen.findByText("Importazione completata")).toBeTruthy();
    expect(fact("Nuovi")).toBe("12");
    expect((await test.store.list("foods")).length).toBe(2);
    expect((await test.store.list("recipes")).length).toBe(1);
    expect((await test.store.listQuarantine()).length).toBe(3);
  });

  it("shows the same comparison in the result, after the import", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    await userEvent.click(screen.getByRole("button", { name: "Mostra il confronto" }));
    expect(await screen.findByText("Nessuna differenza senza spiegazione.")).toBeTruthy();
  });

  it("can be taken back after the result, with a second tap: the device returns to what it held, and the same file can be imported again", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    expect((await test.store.list("foods")).length).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "Annulla l'importazione" }));
    // Nothing happens at the first tap: it asks.
    expect((await test.store.list("foods")).length).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "No, tieni i dati" }));
    await userEvent.click(screen.getByRole("button", { name: "Annulla l'importazione" }));
    await userEvent.click(screen.getByRole("button", { name: "Sì, annulla" }));
    expect(await screen.findByText(/Importazione annullata: 12 record tolti/)).toBeTruthy();
    expect(await test.store.list("foods")).toEqual([]);
    expect(await test.store.listQuarantine()).toEqual([]);
    cleanup();
    await toPreview(test);
    await waitFor(() => expect(fact("Nuovi")).toBe("12"));
  });

  it("importing the same file a second time changes nothing", async () => {
    const test = await createTestRuntime();
    const run = async () => {
      await toPreview(test);
      await userEvent.click(screen.getByRole("link", { name: "Continua" }));
      await userEvent.click(await screen.findByRole("button", { name: /^Importa \d+ record$/ }));
      await screen.findByText("Importazione completata");
    };
    await run();
    const after = await exportBackup(test.runtime.data.ctx);
    cleanup();
    await run();
    expect(fact("Nuovi")).toBe("0");
    expect(fact("Già presenti")).toBe("12");
    const second = JSON.parse(await exportBackup(test.runtime.data.ctx)) as { records: unknown[] };
    expect(second.records.length).toBe((JSON.parse(after) as { records: unknown[] }).records.length);
  });

  it("says per family only what did not simply come in: no zero is written out", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    const families = screen.getByRole("list", { name: "Per famiglia di dati" });
    // Foods: 2 imported, nothing else to say. Daily log: the weight without origin waits in quarantine.
    expect(within(families).getByText("Alimenti").closest("li")?.textContent).toBe("Alimenti2 importati");
    expect(within(families).getByText("Registro giornaliero").closest("li")?.textContent).toBe("Registro giornaliero0 importati · 1 in quarantena");
    expect(families.textContent).not.toMatch(/\b0 (in quarantena|tolti|non dati)/);
  });

  it("offers a report with counts and codes only, which can be copied and downloaded", async () => {
    const test = await createTestRuntime();
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void written.push(text) } });
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    await userEvent.click(screen.getByRole("button", { name: "Copia il rapporto" }));
    expect(await screen.findByText("Rapporto copiato.")).toBeTruthy();
    const report = written[0] ?? "";
    expect(ReportSchema.safeParse(JSON.parse(report)).success).toBe(true);
    for (const leak of [MARKER, FAKE_KEY, "t-rice", "2026-10-01", "80.4", "pizza"]) expect(report).not.toContain(leak);
    expect(JSON.parse(report).apply).toMatchObject({ created: 12, quarantined: 3 });
    expect(screen.getByRole("button", { name: "Scarica il rapporto" })).toBeTruthy();
  });
});

describe("Import: the way back survives leaving the page", () => {
  it("offers the undo on the first step in a later visit, with a second tap, and leaves a record edited since", async () => {
    const test = await createTestRuntime();
    await toPreview(test);
    await userEvent.click(screen.getByRole("link", { name: "Continua" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importa 12 record" }));
    await screen.findByText("Importazione completata");
    cleanup();
    // A later visit: a new flow on the same device.
    await open("/import", test);
    await userEvent.click(await screen.findByRole("button", { name: "Annulla l'importazione" }));
    await userEvent.click(screen.getByRole("button", { name: "Sì, annulla" }));
    expect(await screen.findByText(/Importazione annullata/)).toBeTruthy();
    expect(await test.store.list("foods")).toEqual([]);
    cleanup();
    await open("/import", test);
    expect(screen.queryByRole("button", { name: "Annulla l'importazione" })).toBeNull();
  });
});

describe("Quarantine: retry one row from the payload kept", () => {
  it("imports a row the importer accepts now, without choosing a file, and the row leaves the list", async () => {
    const test = await createTestRuntime();
    const path = "foods/t-oats";
    await test.store.quarantine([
      {
        id: quarantineId(path),
        source: "backup",
        code: "invalid-record",
        reason: `old Engine ${path}: not accepted then`,
        payload: { id: "t-oats", name: "Oats", unit: "g", per: { kcal: 370, p: 13, c: 60, f: 7 }, source: "custom" },
        quarantinedAt: 1,
      },
    ]);
    await open("/settings/import/quarantine", test);
    await userEvent.click(await screen.findByRole("button", { name: "Riprova questa riga" }));
    expect(await screen.findByText("Riga importata.")).toBeTruthy();
    expect((await test.store.list("foods")).length).toBe(1);
    expect(await test.store.listQuarantine()).toEqual([]);
  });
});

describe("Quarantine: conflicts", () => {
  it("offers «Completa i campi vuoti» only when the old row has something Sinew lacks, and fills without overwriting", async () => {
    const test = await createTestRuntime();
    const path = "body/w/2026-10-01";
    const key = { collection: "weigh_ins", id: "00000000-0000-4000-8000-0000000000e1" };
    const mine = { id: key.id, day: "2026-10-01", weightKg: 70.1, source: "manual" };
    await test.store.write([{ ...key, data: mine, hlc: test.runtime.data.ctx.clock.tick(), deleted: false }]);
    await test.store.quarantine([
      {
        id: "conflict-1",
        source: "backup",
        code: "import-conflict",
        reason: "edited in Sinew",
        payload: { collection: "weigh_ins", id: key.id, legacyPath: path, reason: "edited-in-sinew", incoming: { ...mine, weightKg: 69.9, note: "from Engine" } },
        quarantinedAt: 1,
      },
    ]);
    await open("/settings/import/quarantine", test);
    await userEvent.click(await screen.findByRole("button", { name: "Completa i campi vuoti" }));
    expect(await screen.findByText(/ha preso da Engine solo ciò che gli mancava/)).toBeTruthy();
    expect((await test.store.get(key))?.data).toEqual({ ...mine, note: "from Engine" });
    expect(await test.store.listQuarantine()).toEqual([]);
  });
});
