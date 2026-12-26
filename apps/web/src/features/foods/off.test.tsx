import { offHttpError, removeRecord } from "@sinew/data";
import type { OffProduct } from "@sinew/domain";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { classifyOffQuery } from "./off/query";
import { fakeOff, food, networkDown, offProduct, openAt, seedFood } from "./test-support";

const CODE = "8001234567897";
const field = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement;

describe("classifyOffQuery", () => {
  it("tells a name from a barcode, and refuses a barcode that cannot be right instead of searching it as a name", () => {
    expect(classifyOffQuery("  ")).toEqual({ kind: "empty" });
    expect(classifyOffQuery("pasta integrale")).toEqual({ kind: "name", text: "pasta integrale" });
    expect(classifyOffQuery("4 formaggi")).toEqual({ kind: "name", text: "4 formaggi" });
    expect(classifyOffQuery("8001234567897")).toEqual({ kind: "barcode", code: CODE });
    expect(classifyOffQuery("800 1234-567897")).toEqual({ kind: "barcode", code: CODE });
    expect(classifyOffQuery("036000291452")).toEqual({ kind: "barcode", code: "0036000291452" });
    expect(classifyOffQuery("8001234567890")).toEqual({ kind: "bad-barcode", reason: "bad-check-digit" });
    expect(classifyOffQuery("123456789012345")).toEqual({ kind: "bad-barcode", reason: "bad-length" });
  });
});

describe("Open Food Facts search", () => {
  it("asks for something to search before it asks the network", async () => {
    const off = fakeOff();
    await openAt("/foods/off", await createTestRuntime(), { off });
    expect(await screen.findByText("Cerca un prodotto")).toBeTruthy();
    expect(off.calls).toEqual([]);
    expect(screen.getByText(/licenza ODbL/)).toBeTruthy();
  });

  it("searches by name and lists what it finds with the values, flagging incomplete products", async () => {
    const off = fakeOff();
    off.state.results = [offProduct(), offProduct({ code: "4006381333931", name: "Biscotti finti", nutrients: { energyKcal: null, energyKj: null, protein: 6, carbs: null, fat: null, fibre: null, sugars: null, saturated: null, salt: null, sodium: null } })];
    const user = userEvent.setup();
    await openAt("/foods/off", await createTestRuntime(), { off });
    await user.type(await screen.findByLabelText("Nome o codice a barre"), "pasta");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    const row = await screen.findByRole("link", { name: /Pasta di semola/ });
    expect(row.closest("li")?.textContent).toContain("350\u00a0kcal · P\u00a012 · C\u00a072 · G\u00a01,5");
    expect(row.getAttribute("href")).toBe(`/foods/off/${CODE}`);
    expect(screen.getByRole("link", { name: /Biscotti finti/ }).closest("li")?.textContent).toContain("?\u00a0kcal · P\u00a06 · C\u00a0? · G\u00a0?");
    expect(screen.getByText("Incompleto")).toBeTruthy();
    expect(off.calls).toEqual(["search:pasta"]);
  });

  it("looks a typed barcode up by its normalised form, and never asks for a mistyped one", async () => {
    const off = fakeOff();
    off.state.products.set("0036000291452", offProduct({ code: "036000291452", name: "Prodotto UPC finto" }));
    await openAt("/foods/off?q=036000291452", await createTestRuntime(), { off });
    expect(await screen.findByRole("link", { name: /Prodotto UPC finto/ })).toBeTruthy();
    expect(off.calls).toEqual(["product:0036000291452"]);

    cleanup();
    const quiet = fakeOff();
    await openAt("/foods/off?q=8001234567890", await createTestRuntime(), { off: quiet });
    expect(await screen.findByText("L'ultima cifra non torna: controlla di aver scritto bene il codice.")).toBeTruthy();
    expect(quiet.calls).toEqual([]);
  });

  it("says a barcode is unknown and offers to create it by hand with that code", async () => {
    await openAt("/foods/off?q=4006381333931", await createTestRuntime(), { off: fakeOff() });
    expect(await screen.findByText("Prodotto non trovato")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Crea a mano" }).getAttribute("href")).toBe("/foods/new?barcode=4006381333931");
  });

  it("explains a lost connection and works again on retry", async () => {
    const off = fakeOff();
    off.state.error = networkDown();
    off.state.results = [offProduct()];
    const user = userEvent.setup();
    await openAt("/foods/off?q=pasta", await createTestRuntime(), { off });
    expect(await screen.findByText("Open Food Facts non è raggiungibile")).toBeTruthy();
    expect(screen.getByText(/Il tuo archivio funziona lo stesso/)).toBeTruthy();
    off.state.error = null;
    await user.click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByRole("link", { name: /Pasta di semola/ })).toBeTruthy();
  });

  it("names the other failures: slow down, server trouble, a refusal, an answer it cannot read", async () => {
    const cases: [ReturnType<typeof offHttpError> | { kind: "invalid-payload"; message: string }, string][] = [
      [offHttpError(429, "30"), "Troppe richieste a Open Food Facts"],
      [offHttpError(503), "Open Food Facts ha un problema in questo momento"],
      [offHttpError(403), "Open Food Facts ha rifiutato la richiesta"],
      [{ kind: "invalid-payload", message: "no list of products" }, "Risposta inattesa da Open Food Facts"],
    ];
    for (const [error, title] of cases) {
      const off = fakeOff();
      off.state.error = error;
      const view = await openAt("/foods/off?q=pasta", await createTestRuntime(), { off });
      expect(await screen.findByText(title)).toBeTruthy();
      view.unmount();
    }
  });

  it("says when what it shows is an older answer", async () => {
    const off = fakeOff();
    off.state.results = [offProduct()];
    off.state.stale = true;
    await openAt("/foods/off?q=pasta", await createTestRuntime(), { off });
    expect(await screen.findByText(/questi dati sono stati salvati in precedenza/)).toBeTruthy();
  });

  it("answers in English when the language is English", async () => {
    const off = fakeOff();
    off.state.error = networkDown();
    await openAt("/foods/off?q=pasta", await createTestRuntime(), { off, locale: "en" });
    expect(await screen.findByText("Open Food Facts cannot be reached")).toBeTruthy();
  });
});

describe("Open Food Facts preview and import", () => {
  const incomplete = offProduct({ nutrients: { energyKcal: null, energyKj: 1464, protein: 12, carbs: 72, fat: 1.5, fibre: null, sugars: null, saturated: null, salt: null, sodium: 0.004 } });

  it("shows every value, what was worked out and what is missing, without turning missing into zero", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, incomplete);
    await openAt(`/foods/off/${CODE}`, await createTestRuntime(), { off });
    expect(await screen.findByText("Pasta di semola", { exact: false })).toBeTruthy();
    expect(screen.getByText("349,9 kcal")).toBeTruthy();
    expect(screen.getByText("Energia calcolata dai kJ (÷ 4,184)")).toBeTruthy();
    expect(screen.getByText("Sale calcolato dal sodio (× 2,5)")).toBeTruthy();
    expect(screen.getAllByText("Mancante")).toHaveLength(3);
    expect(screen.getByRole("switch", { name: /Usa la porzione \(80 g\) come pezzo/ })).toBeTruthy();
    expect(screen.getByText("Una confezione: 500 g")).toBeTruthy();
  });

  it("a US label: carbohydrates without the fibre and where they come from; a doubt is said, never subtracted", async () => {
    const us = (nutrients: Partial<OffProduct["nutrients"]>) => offProduct({ countries: ["en:united-states"], nutrients: { ...offProduct().nutrients, sugars: 1, ...nutrients } });
    const carbsShown = async (product: OffProduct): Promise<string | null | undefined> => {
      const off = fakeOff();
      off.state.products.set(CODE, product);
      const { unmount } = await openAt(`/foods/off/${CODE}`, await createTestRuntime(), { off });
      const text = `${(await screen.findByText("Carboidrati")).nextSibling?.textContent ?? ""} | ${screen.queryByText(/senza fibra|quelli netti non sono noti|conta la fibra/)?.textContent ?? ""}`;
      unmount();
      return text;
    };
    expect(await carbsShown(us({ carbs: null, carbsTotal: 73, fibre: 10 }))).toBe("63 g | Carboidrati senza fibra: quelli totali dell'etichetta meno la fibra");
    expect(await carbsShown(us({ carbs: null, carbsTotal: 73, fibre: null }))).toBe("73 g | I carboidrati sono quelli totali, fibra compresa: quelli netti non sono noti");
    expect(await carbsShown(us({ carbs: 73, fibre: 10 }))).toMatch(/^73 g \| Prodotto venduto solo dove/);
  });

  it("saves the product as shown with one tap, with the same record the untouched form would write", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const saveFrom = async (names: readonly string[]): Promise<unknown> => {
      const off = fakeOff();
      off.state.products.set(CODE, incomplete);
      const { router } = await openAt(`/foods/off/${CODE}`, test, { off });
      for (const name of names) await user.click(await screen.findByRole("button", { name }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/foods"));
      const stored = await test.runtime.data.store.list("foods");
      expect(stored).toHaveLength(1);
      const { id, ...rest } = stored[0]?.data as { id: string };
      await removeRecord(test.runtime.data.ctx, { collection: "foods", id });
      cleanup();
      return rest;
    };
    const direct = await saveFrom(["Salva"]);
    expect(direct).toMatchObject({ name: "Pasta di semola", barcode: CODE, source: "open-food-facts" });
    expect(await saveFrom(["Modifica", "Salva"])).toEqual(direct);
  });

  it("shows the NOVA group and the additives as Open Food Facts gives them, with no verdict (SNW-498)", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct({ novaGroup: 4, additives: ["en:e330", "en:sorbic-acid"] }));
    await openAt(`/foods/off/${CODE}`, await createTestRuntime(), { off });
    expect(await screen.findByText(/Gruppo NOVA 4: alimenti ultra-trasformati/)).toBeTruthy();
    expect(screen.getByText(/non la qualità nutrizionale/)).toBeTruthy();
    expect(screen.getByText(/Additivi dichiarati \(2\): E330, sorbic acid/)).toBeTruthy();
    cleanup();
    const plain = fakeOff();
    plain.state.products.set(CODE, offProduct());
    await openAt(`/foods/off/${CODE}`, await createTestRuntime(), { off: plain });
    await screen.findByText(/Pasta di semola/);
    expect(screen.queryByText("Secondo Open Food Facts")).toBeNull();
  });

  it("offers the serving as the size of one piece, only when the person turns it on (SNW-333)", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const saved = async (turnOn: boolean): Promise<{ pieceSize: unknown }> => {
      const off = fakeOff();
      off.state.products.set(CODE, incomplete);
      const { router } = await openAt(`/foods/off/${CODE}`, test, { off });
      const toggle = await screen.findByRole("switch", { name: /Usa la porzione \(80 g\) come pezzo/ });
      expect(toggle.getAttribute("aria-checked")).toBe("false");
      if (turnOn) await user.click(toggle);
      await user.click(screen.getByRole("button", { name: "Salva" }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/foods"));
      const stored = await test.runtime.data.store.list("foods");
      const { id, ...rest } = stored[0]?.data as { id: string; pieceSize: unknown };
      await removeRecord(test.runtime.data.ctx, { collection: "foods", id });
      cleanup();
      return rest;
    };
    expect((await saved(false)).pieceSize ?? null).toBeNull();
    expect((await saved(true)).pieceSize).toEqual({ amount: 80, unit: "g" });
  });

  it("imports into the editor with the form already filled, the draft kept, and saves with one tap", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, incomplete);
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const { router } = await openAt(`/foods/off/${CODE}`, test, { off });
    await user.click(await screen.findByRole("button", { name: "Modifica" }));
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Pasta di semola");
    expect(router.state.location.pathname + router.state.location.search).toBe(`/foods/new?off=${CODE}`);
    expect(field("Marca").value).toBe("Marca Finta");
    expect(field("Codice a barre").value).toBe(CODE);
    expect(field("Energia (kcal)").value).toBe("349.9");
    expect(field("Fibre (g)").value).toBe("");
    expect(screen.getByText(/Importato da Open Food Facts/)).toBeTruthy();
    expect(screen.getByText(/Dati mancanti: Fibre, Zuccheri, Grassi saturi/)).toBeTruthy();
    expect(screen.getAllByText("Mancante nella fonte")).toHaveLength(3);
    expect(localStorage.getItem(`sinew.draft./foods/new?off=${CODE}`)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta di semola»");
    const records = await test.runtime.data.store.list("foods");
    expect(records).toHaveLength(1);
    const data = records[0]?.data as { source: string; confirmed: boolean; barcode: string; packSize: { amount: number; unit: string }; per100: Record<string, number | null> };
    expect(data.source).toBe("open-food-facts");
    expect(data.confirmed).toBe(true);
    expect(data.barcode).toBe(CODE);
    expect(data.packSize).toEqual({ amount: 500, unit: "g" });
    expect(data.per100).toMatchObject({ kcal: 349.9, protein: 12, carbs: 72, fat: 1.5, fibre: null, sugars: null, saturated: null, salt: 0.01 });
    expect(localStorage.getItem(`sinew.draft./foods/new?off=${CODE}`)).toBeNull();
  });

  it("marks an import without the four essential values as «to verify»", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct({ nutrients: { energyKcal: 120, energyKj: null, protein: null, carbs: null, fat: null, fibre: null, sugars: null, saturated: null, salt: null, sodium: null } }));
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt(`/foods/off/${CODE}`, test, { off });
    expect(await screen.findByText(/Mancano valori essenziali/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Modifica" }));
    await user.click(await screen.findByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta di semola»");
    const data = (await test.runtime.data.store.list("foods"))[0]?.data as { confirmed: boolean; per100: Record<string, number | null> };
    expect(data.confirmed).toBe(false);
    expect(data.per100["protein"]).toBeNull();
    expect(await screen.findByText("Da verificare")).toBeTruthy();
  });

  it("brings an import back after the screen was left, from the draft alone", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, incomplete);
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const first = await openAt(`/foods/off/${CODE}`, test, { off });
    await user.click(await screen.findByRole("button", { name: "Modifica" }));
    await screen.findByText(/Importato da Open Food Facts/);
    first.unmount();
    await openAt(`/foods/new?off=${CODE}`, test, { off });
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Pasta di semola");
    expect(screen.getByText(/Importato da Open Food Facts/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Scarta le modifiche" }));
    expect(field("Nome").value).toBe("");
    expect(screen.queryByText(/Importato da Open Food Facts/)).toBeNull();
  });

  it("warns about an existing food with the same barcode and still lets the person import", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, incomplete);
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "La mia pasta", barcode: CODE }));
    await openAt(`/foods/off/${CODE}`, test, { off });
    expect(await screen.findByText("Potrebbe esistere già:")).toBeTruthy();
    expect(screen.getByRole("link", { name: "La mia pasta" })).toBeTruthy();
    expect(screen.getByText(/stesso codice a barre/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salva comunque" })).toBeTruthy();
  });

  it("will not import a product with implausible values or no name, and says why", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct({ nutrients: { energyKcal: 100, energyKj: null, protein: 90, carbs: 90, fat: null, fibre: null, sugars: null, saturated: null, salt: null, sodium: null } }));
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt(`/foods/off/${CODE}`, test, { off });
    await user.click(await screen.findByRole("button", { name: "Modifica" }));
    await user.click(await screen.findByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Proteine, carboidrati e grassi insieme superano 100 g")).toBeTruthy();
    expect(await test.runtime.data.store.list("foods")).toHaveLength(0);

    cleanup();
    const nameless = fakeOff();
    nameless.state.products.set("4006381333931", offProduct({ code: "4006381333931", name: null }));
    await openAt("/foods/off/4006381333931", await createTestRuntime(), { off: nameless });
    expect(await screen.findByText("Il prodotto non ha un nome.")).toBeTruthy();
  });

  it("rejects a barcode in the URL that cannot be right", async () => {
    const off = fakeOff();
    await openAt("/foods/off/12345", await createTestRuntime(), { off });
    expect(await screen.findByText("Codice a barre non valido")).toBeTruthy();
    expect(off.calls).toEqual([]);
  });
});
