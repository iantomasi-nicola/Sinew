import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { createTestRuntime } from "../../test-support/runtime";
import { FoodForm } from "./FoodForm";
import { emptyForm } from "./lib/food-form";
import { food, id, openAt, quantity, seedFood, seedFoodAt, seedPrice } from "./test-support";

const stored = async (test: Awaited<ReturnType<typeof createTestRuntime>>, collection: string) => test.runtime.data.store.list(collection);
const field = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement;

describe("Foods list", () => {
  it("narrows the list by aisle and by role, and finds the foods without either (SNW-337)", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Yogurt", aisle: "dairy", role: "D" }));
    await seedFood(test, food({ name: "Pollo", aisle: "meat", role: "P" }));
    await seedFood(test, food({ name: "Sale" }));
    const user = userEvent.setup();
    await openAt("/foods", test);
    await screen.findByText("3 alimenti");
    await user.selectOptions(screen.getByLabelText("Corsia"), "meat");
    expect(await screen.findByText("1 alimento")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Pollo/ })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Corsia"), "");
    await user.selectOptions(screen.getByLabelText("Ruolo nel pasto"), "none");
    expect(await screen.findByText("1 alimento")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Sale/ })).toBeTruthy();
  });

  it("outlines the fields a capture filled in, and stops when the person edits one (SNW-341)", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const form = { ...emptyForm(), name: "Pasta", per100: { ...emptyForm().per100, kcal: "350", protein: "12" } };
    await openAt({ pathname: "/foods/new", state: { applied: { form, via: "photo", changed: 3, conflicts: 0 } } }, test);
    const kcal = await screen.findByLabelText(/Energia/);
    expect(kcal.className).toMatch(/applied/);
    expect((await screen.findByLabelText("Nome")).className).toMatch(/applied/);
    expect(screen.getByLabelText(/Carboidrati/).className).not.toMatch(/applied/);
    await user.type(kcal, "0");
    expect(kcal.className).not.toMatch(/applied/);
  });

  it("«A» on a focused row goes to the plan with that food chosen, and does nothing while typing (SNW-3105)", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Pasta" });
    await seedFood(test, riso);
    const user = userEvent.setup();
    const { router } = await openAt("/foods", test);
    const link = await screen.findByRole("link", { name: /Pasta/ });
    await user.type(screen.getByLabelText("Cerca per nome, marca o codice a barre"), "a");
    expect(router.state.location.pathname).toBe("/foods");
    link.focus();
    await user.keyboard("a");
    expect(router.state.location.pathname).toBe("/meals");
    expect(router.state.location.search).toContain(encodeURIComponent(`food:${riso.id}`).slice(0, 6));
  });

  it("says there are no foods yet, with a way to create one, instead of a blank page", async () => {
    await openAt("/foods", await createTestRuntime());
    expect(await screen.findByText("Nessun alimento")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Aggiungi alimento" }).length).toBeGreaterThan(0);
  });

  it("lists foods with their values, an unknown value as a question mark and never as 0", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Riso", brand: "Marca Finta", per100: { kcal: 350, protein: 7, carbs: 78, fat: null } }));
    await openAt("/foods", test);
    const row = (await screen.findByRole("link", { name: /Riso/ })) as HTMLAnchorElement;
    expect(row.closest("li")?.textContent).toContain("350\u00a0kcal");
    expect(row.closest("li")?.textContent).toContain("P\u00a07 · C\u00a078 · G\u00a0?");
    expect(row.closest("li")?.textContent).toContain("Marca Finta");
    expect(row.getAttribute("href")).toMatch(/^\/foods\//);
  });

  it("searches by name, brand and typed barcode, every word having to match", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Pasta integrale", brand: "Marca Uno", barcode: "8001234567897" }));
    await seedFood(test, food({ name: "Pasta bianca", brand: "Marca Due" }));
    await seedFood(test, food({ name: "Latte", brand: "Marca Uno" }));
    const user = userEvent.setup();
    await openAt("/foods", test);
    const search = await screen.findByLabelText("Cerca per nome, marca o codice a barre");
    expect(screen.getByText("3 alimenti")).toBeTruthy();
    await user.type(search, "pasta marca uno");
    expect(await screen.findByText("1 alimento")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Pasta integrale/ })).toBeTruthy();
    await user.clear(search);
    await user.type(search, "80012345");
    expect(await screen.findByText("1 alimento")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Pasta integrale/ })).toBeTruthy();
    await user.clear(search);
    await user.type(search, "zzz");
    expect(await screen.findByText("Nessun risultato")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Cerca su Open Food Facts" }).length).toBeGreaterThan(0);
  });

  it("draws only the first rows of a long archive, adds the rest on «Mostra altri», and searches all of it", async () => {
    const test = await createTestRuntime();
    for (let n = 0; n < 150; n++) await seedFood(test, food({ id: id(1000 + n), name: `Alimento ${String(n).padStart(3, "0")}` }));
    const user = userEvent.setup();
    await openAt("/foods", test);
    await screen.findByText("150 alimenti");
    const rows = () => screen.getAllByRole("link", { name: /^Alimento \d{3}/ });
    expect(rows()).toHaveLength(60);
    await user.click(screen.getByRole("button", { name: "Mostra altri 90" }));
    expect(rows()).toHaveLength(120);
    // A row that is not drawn yet is still found by the search.
    await user.type(await screen.findByLabelText("Cerca per nome, marca o codice a barre"), "alimento 149");
    expect(await screen.findByText("1 alimento")).toBeTruthy();
    expect(rows()).toHaveLength(1);
  });

  it("orders by name, accents and case aside, or by what was touched last", async () => {
    const test = await createTestRuntime();
    const base = Date.now() - 60_000;
    await seedFoodAt(test, food({ name: "zucchine" }), base);
    await seedFoodAt(test, food({ name: "Àcqua" }), base + 1);
    await seedFoodAt(test, food({ name: "mela" }), base + 2);
    const user = userEvent.setup();
    await openAt("/foods", test);
    await screen.findByText("3 alimenti");
    const names = () => screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/foods/") && !a.getAttribute("href")?.startsWith("/foods/off") && !["/foods/new", "/foods/scan", "/foods/photo"].includes(a.getAttribute("href") ?? "")).map((a) => a.textContent?.split(" kcal")[0]?.replace(/\d.*/, "").trim());
    expect(names()).toEqual(["Àcqua", "mela", "zucchine"]);
    await user.selectOptions(screen.getByLabelText("Ordine"), "recent");
    expect(names()).toEqual(["mela", "Àcqua", "zucchine"]);
  });

  it("sets aside a stored item it cannot read, says so, and still lists the others", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Riso" }));
    await test.store.write([{ collection: "foods", id: id(900), data: { name: "rotto" }, hlc: `${String(Date.now() - 1000).padStart(15, "0")}:000000:other`, deleted: false }]);
    await openAt("/foods", test);
    expect(await screen.findByText(/Elementi non leggibili e ignorati: 1/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Riso/ })).toBeTruthy();
    expect(document.querySelector("details")?.open).toBe(false);
  });
});

describe("Food editor", () => {
  it("creates a food, keeps unknown values unknown (null, not 0), and goes back to the list with a confirmation", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Riso basmati");
    await user.type(field("Energia (kcal)"), "350");
    await user.type(field("Proteine (g)"), "8,5");
    await user.type(field("Carboidrati (g)"), "78");
    await user.type(field("Grassi (g)"), "0.6");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Salvato «Riso basmati»")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods");
    const records = await stored(test, "foods");
    expect(records).toHaveLength(1);
    const data = records[0]?.data as { per100: Record<string, number | null>; source: string; confirmed: boolean; barcode: string | null };
    expect(data.per100).toEqual({ kcal: 350, protein: 8.5, carbs: 78, fat: 0.6, fibre: null, sugars: null, saturated: null, salt: null });
    expect(data.source).toBe("user");
    expect(data.confirmed).toBe(true);
    expect(data.barcode).toBeNull();
    expect((await screen.findByRole("link", { name: /Riso basmati/ })).closest("li")?.textContent).toContain("P\u00a08,5 · C\u00a078 · G\u00a00,6");
  });

  it("explains every refusal next to the field and saves nothing", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt("/foods/new", test);
    await user.click(await screen.findByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Questo campo è obbligatorio")).toBeTruthy();
    expect(screen.getByText("Alcuni campi non sono validi: correggili e salva di nuovo.")).toBeTruthy();

    await user.type(field("Nome"), "Prova");
    await user.type(field("Energia (kcal)"), "abc");
    await user.type(field("Codice a barre"), "8001234567890");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("L'ultima cifra non torna: controlla di aver scritto bene il codice")).toBeTruthy();
    expect(screen.getAllByText("Scrivi un numero, ad esempio 12,5").length).toBeGreaterThan(0);

    await user.clear(field("Energia (kcal)"));
    await user.clear(field("Codice a barre"));
    await user.type(field("Proteine (g)"), "60");
    await user.type(field("Carboidrati (g)"), "60");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Proteine, carboidrati e grassi insieme superano 100 g")).toBeTruthy();

    await user.clear(field("Proteine (g)"));
    await user.clear(field("Carboidrati (g)"));
    await user.type(field("Energia (kcal)"), "1000");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/fuori scala/)).toBeTruthy();
    expect(await stored(test, "foods")).toHaveLength(0);
    await user.type(field("Energia (kcal)"), "{Backspace}");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Prova»");
    expect(await stored(test, "foods")).toHaveLength(1);
  });

  it("lets a size be typed through «0» on the way to «0,5» (this once broke the screen), and refuses a size of zero only on save", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Uova");
    await user.type(screen.getByLabelText("Un pezzo"), "0");
    expect(screen.getByLabelText("Nome")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Scrivi una quantità maggiore di zero, in unità coerente con la base (g o ml)")).toBeTruthy();
    expect(await stored(test, "foods")).toHaveLength(0);
    await user.type(screen.getByLabelText("Un pezzo"), ",5");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Uova»");
    expect((await stored(test, "foods"))[0]?.data).toMatchObject({ pieceSize: { amount: 0.5, unit: "g" } });
  });

  it("keeps what was typed when the screen is left, brings it back, and forgets it only when told to", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    const first = await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Bozza di pasta");
    await user.type(field("Energia (kcal)"), "355");
    first.unmount();
    expect(localStorage.getItem("sinew.draft./foods/new")).not.toBeNull();

    await openAt("/foods/new", test);
    await screen.findByLabelText("Nome");
    expect(field("Nome").value).toBe("Bozza di pasta");
    expect(field("Energia (kcal)").value).toBe("355");
    expect(screen.getByText(/Bozza ripristinata/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Scarta le modifiche" }));
    expect(field("Nome").value).toBe("");
    expect(localStorage.getItem("sinew.draft./foods/new")).toBeNull();
    expect(screen.queryByText(/Bozza ripristinata/)).toBeNull();
  });

  it("drops the draft once the food is saved", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Mela");
    expect(localStorage.getItem("sinew.draft./foods/new")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Mela»");
    expect(localStorage.getItem("sinew.draft./foods/new")).toBeNull();
  });

  it("writes a food and its price together: if the price cannot be stored the food is not saved either (SNW-335)", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Mela");
    await user.type(field("Prezzo (EUR)"), "2,30");
    const write = test.runtime.data.store.write.bind(test.runtime.data.store);
    vi.spyOn(test.runtime.data.store, "write").mockImplementation(async (records) => {
      if (records.some((r) => r.collection === "food_prices")) throw Object.assign(new Error("full"), { name: "StorageFullError" });
      return write(records);
    });
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByRole("alert");
    expect(await stored(test, "foods")).toHaveLength(0);
    expect(await stored(test, "food_prices")).toHaveLength(0);
  });

  it("lets the portion range be in pieces when the food has a piece size, and saves it so (SNW-984)", async () => {
    const test = await createTestRuntime();
    const uovo = food({ name: "Uovo", role: "P", pieceSize: quantity(60, "g") });
    await seedFood(test, uovo);
    const user = userEvent.setup();
    await openAt(`/foods/${uovo.id}`, test);
    await user.selectOptions(await screen.findByLabelText("Porzione in"), "piece");
    await user.type(screen.getByLabelText(/Porzione min/), "1");
    await user.type(screen.getByLabelText(/Porzione max/), "2");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Uovo»");
    const saved = (await stored(test, "foods"))[0]?.data as { portion: { min: { unit: string; amount: number }; max: { amount: number } } };
    expect(saved.portion.min).toEqual({ amount: 1, unit: "piece" });
    expect(saved.portion.max.amount).toBe(2);
  });

  it("types the Nutri-Score letter by hand, as the person's own, and takes it off again (SNW-495)", async () => {
    const test = await createTestRuntime();
    const pane = food({ name: "Pane" });
    await seedFood(test, pane);
    const user = userEvent.setup();
    const first = await openAt(`/foods/${pane.id}`, test);
    await user.selectOptions(await screen.findByLabelText("Nutri-Score (dall'etichetta)"), "b");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pane»");
    expect(((await stored(test, "foods"))[0]?.data as { nutriScore: { grade: string; source: string } }).nutriScore).toMatchObject({ grade: "b", source: "user" });
    first.unmount();
    await openAt(`/foods/${pane.id}`, test);
    const select = (await screen.findByLabelText("Nutri-Score (dall'etichetta)")) as HTMLSelectElement;
    expect(select.value).toBe("b");
    await user.selectOptions(select, "");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(((await stored(test, "foods"))[0]?.data as { nutriScore?: unknown }).nutriScore ?? null).toBeNull());
  });

  it("asks which to keep when a new food arrives on a screen that already has a draft (SNW-682)", async () => {
    const test = await createTestRuntime();
    const seedForm = { ...emptyForm(), name: "Dal testo" };
    localStorage.setItem("sinew.draft./foods/new", JSON.stringify({ form: { ...emptyForm(), name: "Dalla bozza" }, origin: null }));
    const user = userEvent.setup();
    const first = await openAt({ pathname: "/foods/new", state: { draft: { form: seedForm, origin: null } } }, test);
    expect(await screen.findByText("Hai già una bozza non salvata")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Riprendi la bozza" }));
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Dalla bozza");
    first.unmount();
    await openAt({ pathname: "/foods/new", state: { draft: { form: seedForm, origin: null } } }, test);
    await user.click(await screen.findByRole("button", { name: "Usa il nuovo" }));
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Dal testo");
  });

  it("ignores a draft that is not valid instead of breaking the screen", async () => {
    localStorage.setItem("sinew.draft./foods/new", "{not json");
    const first = await openAt("/foods/new", await createTestRuntime());
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("");
    first.unmount();
    localStorage.setItem("sinew.draft./foods/new", JSON.stringify({ form: { name: 5 }, origin: null }));
    await openAt("/foods/new", await createTestRuntime());
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("");
    expect(localStorage.getItem("sinew.draft./foods/new")).toBeNull();
  });

  it("edits a stored food and its price, which is marked as typed by the person", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso", per100: { kcal: 350, protein: 7, carbs: 78, fat: 0.6 } });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test);
    expect((await screen.findByLabelText("Nome") as HTMLInputElement).value).toBe("Riso");
    expect(field("Energia (kcal)").value).toBe("350");
    await user.clear(field("Energia (kcal)"));
    await user.type(field("Energia (kcal)"), "360");
    await user.type(field("Prezzo (EUR)"), "2,30");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Riso»");
    const foodRecord = (await stored(test, "foods"))[0]?.data as { per100: { kcal: number } };
    expect(foodRecord.per100.kcal).toBe(360);
    const prices = await stored(test, "food_prices");
    expect(prices).toHaveLength(1);
    expect(prices[0]?.data).toMatchObject({ foodId: riso.id, money: { minor: 230, currency: "EUR" }, per: { amount: 1, unit: "kg" }, source: "user", confirmed: true });
  });

  it("shows a stored price with its origin and keeps it unchanged when only something else is edited", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso" });
    await seedFood(test, riso);
    await seedPrice(test, riso.id, 199, { amount: 1, unit: "kg" }, 500);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test);
    expect((await screen.findByLabelText("Prezzo (EUR)") as HTMLInputElement).value).toBe("1.99");
    expect(screen.getByText("Inserito da te")).toBeTruthy();
    await user.type(field("Marca"), "Marca Finta");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Riso»");
    expect((await stored(test, "food_prices"))[0]?.data).toMatchObject({ money: { minor: 199 }, asOf: "2026-10-01" });
  });

  it("keeps the Nutri-Score letter and the photo of a stored food when something else is edited, and says when the values changed after the letter", async () => {
    const test = await createTestRuntime();
    const photo = { source: "open-food-facts" as const, url: "https://images.openfoodfacts.org/images/products/1/front.200.jpg", largeUrl: "https://images.openfoodfacts.org/images/products/1/front.400.jpg" };
    const per100 = { kcal: 350, protein: 12, carbs: 72, fat: 1.5 };
    const pasta = food({ name: "Pasta", per100, nutriScore: { grade: "a", source: "open-food-facts", readFrom: { basis: "g", per100: { ...per100, fibre: null, sugars: null, saturated: null, salt: null } } }, photo });
    await seedFood(test, pasta);
    const user = userEvent.setup();
    await openAt(`/foods/${pasta.id}`, test);
    await screen.findByLabelText("Nome");
    expect(screen.queryByText(/valori sono stati modificati dopo/)).toBeNull();

    await user.type(field("Marca"), "Marca Finta");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta»");
    const kept = (await stored(test, "foods"))[0]?.data as { brand: string; nutriScore: { grade: string; source: string; readFrom: { per100: { kcal: number } } }; photo: { source: string; url: string; largeUrl: string; attribution: string } };
    expect(kept.brand).toBe("Marca Finta");
    expect(kept.nutriScore).toMatchObject({ grade: "a", source: "open-food-facts", readFrom: { basis: "g", per100: { kcal: 350, protein: 12, carbs: 72, fat: 1.5, fibre: null } } });
    expect(kept.photo).toMatchObject({ source: "open-food-facts", url: photo.url, largeUrl: photo.largeUrl });
    expect(kept.photo.attribution).toContain("Open Food Facts");

    // Changing a value keeps the letter, but the screen says it was read from other values; the fingerprint is not rewritten.
    await user.click(await screen.findByRole("link", { name: /Pasta/ }));
    await screen.findByLabelText("Nome");
    await user.clear(field("Energia (kcal)"));
    await user.type(field("Energia (kcal)"), "360");
    expect(await screen.findByText("Lettera di Open Food Facts; i valori sono stati modificati dopo.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta»");
    const after = (await stored(test, "foods"))[0]?.data as { per100: { kcal: number }; nutriScore: { grade: string; readFrom: { per100: { kcal: number } } }; photo: { url: string } };
    expect(after.per100.kcal).toBe(360);
    expect(after.nutriScore).toMatchObject({ grade: "a", readFrom: { per100: { kcal: 350 } } });
    expect(after.photo.url).toBe(photo.url);
  });

  it("a food without a letter or a photo is saved without them", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso" });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test);
    await user.type(await screen.findByLabelText("Marca"), "X");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Riso»");
    const data = (await stored(test, "foods"))[0]?.data as Record<string, unknown>;
    expect(data["nutriScore"] ?? null).toBeNull();
    expect(data["photo"] ?? null).toBeNull();
  });

  it("deletes with an undo that brings the food and its price back", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso" });
    await seedFood(test, riso);
    await seedPrice(test, riso.id, 199, { amount: 1, unit: "kg" }, 500);
    const user = userEvent.setup();
    const { router } = await openAt(`/foods/${riso.id}`, test);
    await user.click(await screen.findByRole("button", { name: "Elimina" }));
    expect(await screen.findByText("Eliminato «Riso»")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods");
    expect(await stored(test, "foods")).toHaveLength(0);
    expect(await stored(test, "food_prices")).toHaveLength(0);
    expect(screen.queryByRole("link", { name: /Riso/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByRole("link", { name: /Riso/ })).toBeTruthy();
    expect(await stored(test, "foods")).toHaveLength(1);
    expect(await stored(test, "food_prices")).toHaveLength(1);
    // The glass snackbar leaves with a short exit transition.
    await vi.waitFor(() => expect(screen.queryByText(/Eliminato/)).toBeNull());
  });

  it("says a food is missing when the link points to nothing", async () => {
    await openAt(`/foods/${id(999)}`, await createTestRuntime());
    expect(await screen.findByText("Alimento non trovato")).toBeTruthy();
  });

  it("warns about a possible duplicate while a new food is typed, without blocking it", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Pasta integrale", brand: "Marca Uno" }));
    const user = userEvent.setup();
    await openAt("/foods/new", test);
    await user.type(await screen.findByLabelText("Nome"), "integrale pasta");
    await user.type(field("Marca"), "marca uno");
    expect(await screen.findByText("Potrebbe esistere già:")).toBeTruthy();
    expect(screen.getByText(/stesso nome e marca/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("serves every screen of the group at its own URL, and sends a path that is none of them back to the list", async () => {
    const test = await createTestRuntime();
    const view = await openAt("/foods/a/b/c", test);
    expect(await screen.findByText("Nessun alimento")).toBeTruthy();
    expect(view.router.state.location.pathname).toBe("/foods");
    view.unmount();
    const recipes = await openAt("/recipes/a/b", test);
    expect(await screen.findByText("Nessuna ricetta")).toBeTruthy();
    expect(recipes.router.state.location.pathname).toBe("/recipes");
    recipes.unmount();
    const off = await openAt("/foods/other/xyz", test);
    expect(await screen.findByText("Nessun alimento")).toBeTruthy();
    expect(off.router.state.location.pathname).toBe("/foods");
  });

  it("speaks English when the language is English", async () => {
    await openAt("/foods/new", await createTestRuntime(), { locale: "en" });
    expect(await screen.findByLabelText("Name")).toBeTruthy();
    expect(screen.getByLabelText("Energy (kcal)")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Values per" })).toBeTruthy();
    expect((screen.getByRole("radio", { name: "100 g" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("Pack and price", { selector: "section" })).toBeTruthy();
  });

  it("shows every field at once, with no collapsible section, and the unit of each value inside its field", async () => {
    await openAt("/foods/new", await createTestRuntime());
    await screen.findByLabelText("Nome");
    expect(document.querySelector("details, summary")).toBeNull();
    for (const label of ["Nome", "Marca", "Codice a barre", "Corsia", "Energia (kcal)", "Proteine (g)", "Carboidrati (g)", "Grassi (g)", "Fibre (g)", "Zuccheri (g)", "Grassi saturi (g)", "Sale (g)", "Un pezzo", "Una confezione", "Prezzo (EUR)", "Riferito a", "Note"]) {
      expect(screen.getByLabelText(label), label).toBeTruthy();
    }
    // An unknown value is a question mark, never 0; the unit is written in the field.
    expect(field("Fibre (g)").placeholder).toBe("?");
    expect(field("Fibre (g)").value).toBe("");
    expect(field("Energia (kcal)").parentElement?.textContent).toContain("kcal");
    expect(field("Sale (g)").parentElement?.textContent).toContain("g");
    expect(screen.getAllByRole("button", { name: "Salva" })).toHaveLength(1);
  });

  it("changing the basis to millilitres swaps the units, says that sizes and price must be typed again, and only when there was something to lose", async () => {
    const test = await createTestRuntime();
    const latte = food({ name: "Latte", basis: "ml", per100: { kcal: 46, protein: 3.3, carbs: 4.8, fat: 1.5 } });
    const user = userEvent.setup();
    await seedFood(test, latte);
    await openAt(`/foods/${latte.id}`, test);
    await screen.findByLabelText("Nome");
    expect((screen.getByRole("radio", { name: "100 ml" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/vanno riscritti/)).toBeNull();
    await user.type(screen.getByLabelText("Una confezione"), "1");
    await user.click(screen.getByRole("radio", { name: "100 g" }));
    expect(await screen.findByText(/vanno riscritti/)).toBeTruthy();
    expect((screen.getByLabelText("Una confezione") as HTMLInputElement).value).toBe("");
    expect(within(screen.getByLabelText("Una confezione").closest("div") as HTMLElement).getAllByRole("option").map((o) => o.textContent)).toEqual(["g", "kg"]);
    // SNW-483: «Undo» gives back the basis and what was written in it.
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    expect((screen.getByRole("radio", { name: "100 ml" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Una confezione") as HTMLInputElement).value).toBe("1");
    expect(screen.queryByText(/vanno riscritti/)).toBeNull();
  });
});

describe("FoodForm hook-up points", () => {
  const props = {
    form: emptyForm(),
    version: 0,
    problems: [],
    flagMissing: [],
    locale: "it" as const,
    priceOrigin: null,
    onChange: () => undefined,
    onNutrient: () => undefined,
    onQuantityStatus: () => undefined,
  };

  it("has no shortcut beside the barcode until a handler is given: no handler, no dead button", () => {
    render(
      <LocaleProvider initial="it">
        <FoodForm {...props} />
      </LocaleProvider>,
    );
    expect(screen.queryByRole("button", { name: "Scansiona" })).toBeNull();
  });

  it("shows the shortcut beside the barcode once a handler exists, in the same row as the input and apart from its label, and calls it", async () => {
    const onPhoto = vi.fn();
    render(
      <LocaleProvider initial="it">
        <FoodForm {...props} onPhoto={onPhoto} />
      </LocaleProvider>,
    );
    const row = screen.getByLabelText("Codice a barre").parentElement as HTMLElement;
    expect(row.contains(screen.getByRole("button", { name: "Scansiona" }))).toBe(true);
    expect(row.contains(screen.getByText("Codice a barre", { selector: "label" }))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Scansiona" }));
    expect(onPhoto).toHaveBeenCalledTimes(1);
  });
});
