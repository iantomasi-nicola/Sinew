import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { food, id, openAt, quantity, seedFood, seedPrice, seedRecipe } from "./test-support";

const PASTA = food({ name: "Pasta finta", per100: { kcal: 350, protein: 12, carbs: 72, fat: 1.5 } });
const OLIO = food({ name: "Olio finto", per100: { kcal: 884, protein: 0, carbs: 0, fat: 100 } });
const row = (name: string): HTMLElement => screen.getByText(name, { selector: "span" }).closest("li") as HTMLElement;

/** The «per serving» card of a nutrient (the same label also appears, closed, in the whole-recipe section). */
async function perServing(label: string): Promise<string> {
  return (await screen.findAllByText(label, { selector: "dt" }))[0]?.parentElement?.textContent ?? "";
}

async function add(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.type(await screen.findByLabelText("Aggiungi un ingrediente"), name);
  await user.click(screen.getByRole("button", { name: new RegExp(name) }));
}

describe("Recipes list", () => {
  it("says there are no recipes yet, with a way to create one", async () => {
    await openAt("/recipes", await createTestRuntime());
    expect(await screen.findByText("Nessuna ricetta")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Nuova ricetta" }).length).toBeGreaterThan(0);
  });

  it("lists recipes with portions and the energy of one portion, a lower bound when an ingredient has no energy", async () => {
    const test = await createTestRuntime();
    const mistero = food({ name: "Mistero finto", per100: { kcal: null, protein: 10 } });
    for (const f of [PASTA, OLIO, mistero]) await seedFood(test, f);
    await seedRecipe(test, "Pasta all'olio", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }, { foodId: OLIO.id, quantity: quantity(10, "g") }], 700);
    await seedRecipe(test, "Solo mistero", 1, [{ foodId: mistero.id, quantity: quantity(100, "g") }], 701);
    await seedRecipe(test, "Con mistero", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }, { foodId: mistero.id, quantity: quantity(100, "g") }], 702);
    await openAt("/recipes", test);
    expect((await screen.findByRole("link", { name: /Pasta all'olio/ })).closest("li")?.textContent).toContain("Porzioni: 2 · ingredienti: 2");
    // (200 x 350 + 10 x 884) / 100 / 2 = 394.2
    expect(screen.getByRole("link", { name: /Pasta all'olio/ }).closest("li")?.textContent).toContain("394 kcal");
    expect(screen.getByRole("link", { name: /Pasta all'olio/ }).closest("li")?.textContent).not.toContain("≥");
    expect(screen.getByRole("link", { name: /Solo mistero/ }).closest("li")?.textContent).toContain("n.d.");
    expect(screen.getByRole("link", { name: /Con mistero/ }).closest("li")?.textContent).toContain("≥ 350 kcal");
  });

  it("sets aside a recipe it cannot read and still lists the others", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedRecipe(test, "Buona", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 700);
    await test.store.write([{ collection: "recipes", id: id(901), data: { name: "rotta", servings: 0, ingredients: [] }, hlc: `${String(Date.now() - 1000).padStart(15, "0")}:000000:other`, deleted: false }]);
    await openAt("/recipes", test);
    expect(await screen.findByText(/Ricette non leggibili e ignorate: 1/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Buona/ })).toBeTruthy();
  });
});

describe("Recipe editor", () => {
  it("needs a food first, and says so", async () => {
    await openAt("/recipes/new", await createTestRuntime());
    expect(await screen.findByText("Prima serve un alimento")).toBeTruthy();
  });

  it("counts the nutrients of a recipe with an independent calculation, converting kilos, and saves it", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    const user = userEvent.setup();
    await openAt("/recipes/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Pasta all'olio");
    await user.clear(screen.getByLabelText("Porzioni"));
    await user.type(screen.getByLabelText("Porzioni"), "2");
    await add(user, "Pasta");
    await add(user, "Olio");
    // 0,2 kg of pasta and 10 g of oil: the unit changes, the grams do not.
    const pasta = within(row("Pasta finta"));
    await user.clear(pasta.getByLabelText("Quantità"));
    await user.type(pasta.getByLabelText("Quantità"), "0,2");
    await user.selectOptions(pasta.getByLabelText("Unità"), "kg");
    const oil = within(row("Olio finto"));
    await user.clear(oil.getByLabelText("Quantità"));
    await user.type(oil.getByLabelText("Quantità"), "10");

    // Per serving, worked out here and not by the app: grams x per-100 / 100 / servings.
    const per = (a: number, b: number) => (200 * a + 10 * b) / 100 / 2;
    expect(await perServing("Energia")).toBe(`Energia${Math.round(per(350, 884))} kcal`);
    expect(await perServing("Proteine")).toBe(`Proteine${per(12, 0)} g`);
    expect(await perServing("Carboidrati")).toBe(`Carboidrati${per(72, 0)} g`);
    expect(await perServing("Grassi")).toBe(`Grassi${String(per(1.5, 100)).replace(".", ",")} g`);
    expect(screen.queryByText(/Dati mancanti/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta all'olio»");
    const records = await test.runtime.data.store.list("recipes");
    expect(records).toHaveLength(1);
    expect(records[0]?.data).toMatchObject({ name: "Pasta all'olio", servings: 2, ingredients: [{ foodId: PASTA.id, quantity: { amount: 0.2, unit: "kg" } }, { foodId: OLIO.id, quantity: { amount: 10, unit: "g" } }] });
    expect((await screen.findByRole("link", { name: /Pasta all'olio/ })).closest("li")?.textContent).toContain("394 kcal");
  });

  it("shows the totals of the whole recipe with the same figures, behind a section that starts closed", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    const recipe = await seedRecipe(test, "Pasta all'olio", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }, { foodId: OLIO.id, quantity: quantity(10, "g") }], 700);
    const user = userEvent.setup();
    await openAt(`/recipes/${recipe.id}`, test);
    await screen.findByText("Per porzione");
    const details = screen.getByText("Totale della ricetta").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await user.click(screen.getByText("Totale della ricetta"));
    expect(within(details).getByText("Energia").parentElement?.textContent).toContain("788");
  });

  it("reports an ingredient with no energy value as missing and the total as a lower bound, never as zero", async () => {
    const test = await createTestRuntime();
    const mistero = food({ name: "Mistero finto", per100: { kcal: null, protein: 10 } });
    await seedFood(test, PASTA);
    await seedFood(test, mistero);
    const recipe = await seedRecipe(test, "Con mistero", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }, { foodId: mistero.id, quantity: quantity(100, "g") }], 700);
    await openAt(`/recipes/${recipe.id}`, test);
    expect(await screen.findByText(/Dati mancanti, non contati come zero: Mistero finto \(Energia, Carboidrati, Grassi\)/)).toBeTruthy();
    const kcal = await perServing("Energia");
    expect(kcal).toContain("≥ 350 kcal");
    expect(kcal).toContain("copertura 50%");
    // Protein is stated by both foods: it is counted in full, with no lower-bound mark.
    expect(await perServing("Proteine")).toBe("Proteine22 g");
  });

  it("shows «n.d.» when nothing is known about a nutrient", async () => {
    const test = await createTestRuntime();
    const mistero = food({ name: "Mistero finto", per100: { kcal: null, protein: 10 } });
    await seedFood(test, mistero);
    const recipe = await seedRecipe(test, "Solo mistero", 1, [{ foodId: mistero.id, quantity: quantity(100, "g") }], 700);
    await openAt(`/recipes/${recipe.id}`, test);
    expect(await perServing("Energia")).toContain("n.d.");
  });

  it("asks what a piece weighs before it counts pieces, and counts them once it knows", async () => {
    const test = await createTestRuntime();
    const uovo = food({ name: "Uovo finto", per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 } });
    await seedFood(test, uovo);
    const user = userEvent.setup();
    const first = await openAt("/recipes/new", test);
    await add(user, "Uovo");
    expect(within(row("Uovo finto")).queryByRole("option", { name: "pezzi" })).toBeNull();
    first.unmount();

    const sized = food({ name: "Uovo medio finto", per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, pieceSize: quantity(60, "g") });
    const test2 = await createTestRuntime();
    await seedFood(test2, sized);
    const recipe = await seedRecipe(test2, "Due uova", 1, [{ foodId: sized.id, quantity: quantity(2, "piece") }], 700);
    const second = await openAt(`/recipes/${recipe.id}`, test2);
    // 2 pieces x 60 g = 120 g; 120 x 143 / 100 = 171.6
    expect(await perServing("Energia")).toContain("172 kcal");
    second.unmount();

    // A recipe that holds pieces of a food that lost its size says so instead of counting zero.
    const test3 = await createTestRuntime();
    const bare = food({ name: "Pezzo senza peso" });
    await seedFood(test3, bare);
    const stuck = await seedRecipe(test3, "Pezzi", 1, [{ foodId: bare.id, quantity: quantity(2, "piece") }], 700);
    await openAt(`/recipes/${stuck.id}`, test3);
    expect(await screen.findByText(/serve sapere quanto pesa un pezzo o una confezione di: Pezzo senza peso/)).toBeTruthy();
  });

  it("gives the cost of the priced ingredients only, says it is partial, and names what has no price", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    await seedPrice(test, PASTA.id, 160, { amount: 1, unit: "kg" }, 500);
    const recipe = await seedRecipe(test, "Pasta all'olio", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }, { foodId: OLIO.id, quantity: quantity(10, "g") }], 700);
    await openAt(`/recipes/${recipe.id}`, test);
    // 200 g at 1,60 EUR/kg = 0,32 EUR; 0,16 EUR a serving
    expect(await screen.findByText(/Costo parziale da 0,32/)).toBeTruthy();
    expect(screen.getByText(/0,16.* a porzione/)).toBeTruthy();
    expect(screen.getByText(/mancano i prezzi di: Olio finto/)).toBeTruthy();
  });

  it("says no price is known when none is", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const recipe = await seedRecipe(test, "Pasta", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 700);
    await openAt(`/recipes/${recipe.id}`, test);
    expect(await screen.findByText("Costo: nessun prezzo noto.")).toBeTruthy();
  });

  it("explains every refusal and saves nothing", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const user = userEvent.setup();
    await openAt("/recipes/new", test);
    await user.clear(await screen.findByLabelText("Porzioni"));
    await user.type(screen.getByLabelText("Porzioni"), "1,5");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Questo campo è obbligatorio")).toBeTruthy();
    expect(screen.getByText("Scrivi un numero intero di porzioni, almeno 1")).toBeTruthy();
    expect(screen.getByText("Aggiungi almeno un ingrediente")).toBeTruthy();

    await user.type(screen.getByLabelText("Nome"), "Prova");
    await user.clear(screen.getByLabelText("Porzioni"));
    await user.type(screen.getByLabelText("Porzioni"), "2");
    await add(user, "Pasta");
    await user.clear(within(row("Pasta finta")).getByLabelText("Quantità"));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Scrivi una quantità maggiore di zero")).toBeTruthy();
    await user.type(within(row("Pasta finta")).getByLabelText("Quantità"), "abc");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(0);
  });

  it("does not offer a food that is already an ingredient", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const user = userEvent.setup();
    await openAt("/recipes/new", test);
    await add(user, "Pasta");
    await user.type(screen.getByLabelText("Aggiungi un ingrediente"), "Pasta");
    expect(await screen.findByText("Nessun alimento corrisponde, o è già nella ricetta.")).toBeTruthy();
  });

  it("removes an ingredient and updates the totals", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    const recipe = await seedRecipe(test, "Pasta all'olio", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }, { foodId: OLIO.id, quantity: quantity(100, "g") }], 700);
    const user = userEvent.setup();
    await openAt(`/recipes/${recipe.id}`, test);
    expect(await perServing("Energia")).toContain("1234 kcal");
    await user.click(screen.getByRole("button", { name: "Rimuovi Olio finto" }));
    expect(await perServing("Energia")).toContain("350 kcal");
  });

  it("flags an ingredient whose food was deleted, and still counts the rest", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const gone = food({ name: "Sparito" });
    const recipe = await seedRecipe(test, "Orfana", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }, { foodId: gone.id, quantity: quantity(100, "g") }], 700);
    await openAt(`/recipes/${recipe.id}`, test);
    expect(await screen.findByText("Alimento eliminato")).toBeTruthy();
    expect(screen.getByText(/Ingredienti non contati nei totali \(quantità non valida\): 1/)).toBeTruthy();
    expect(await perServing("Energia")).toContain("350 kcal");
  });

  it("keeps an unfinished recipe as a draft per route, and discards it on request", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const user = userEvent.setup();
    const first = await openAt("/recipes/new", test);
    await user.type(await screen.findByLabelText("Nome"), "Bozza di ricetta");
    await add(user, "Pasta");
    first.unmount();
    await openAt("/recipes/new", test);
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Bozza di ricetta");
    expect(screen.getByText("Pasta finta")).toBeTruthy();
    expect(screen.getByText(/Bozza ripristinata/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Scarta le modifiche" }));
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Quantità")).toBeNull();
    expect(localStorage.getItem("sinew.draft./recipes/new")).toBeNull();
  });

  it("deletes with an undo", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const recipe = await seedRecipe(test, "Da eliminare", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 700);
    const user = userEvent.setup();
    await openAt(`/recipes/${recipe.id}`, test);
    await user.click(await screen.findByRole("button", { name: "Elimina ricetta" }));
    expect(await screen.findByText("Eliminato «Da eliminare»")).toBeTruthy();
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByRole("link", { name: /Da eliminare/ })).toBeTruthy();
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(1);
  });

  it("says a recipe is missing when the link points to nothing", async () => {
    await openAt(`/recipes/${id(999)}`, await createTestRuntime());
    expect(await screen.findByText("Ricetta non trovata")).toBeTruthy();
  });

  it("tells a food, from the food's own screen, how many recipes use it", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedRecipe(test, "Uno", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 700);
    await seedRecipe(test, "Due", 1, [{ foodId: PASTA.id, quantity: quantity(50, "g") }], 701);
    await openAt(`/foods/${PASTA.id}`, test);
    expect(await screen.findByText(/Ricette che lo usano: 2/)).toBeTruthy();
  });
});

describe("Recipe from a meal (SNW-954)", () => {
  it("opens with the portions the meal had, and flags a recipe that already has the name", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedRecipe(test, "Pasta e olio", 2, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 7);
    await openAt({ pathname: "/recipes/new", state: { recipeSeed: { name: "Pasta  e Olio", servings: 3, ingredients: [{ foodId: PASTA.id, quantity: { amount: 80, unit: "g" } }] } } }, test);
    expect(((await screen.findByLabelText("Porzioni")) as HTMLInputElement).value).toBe("3");
    expect(await screen.findByText(/Esiste già una ricetta con questo nome/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pasta e olio" }).getAttribute("href")).toBe(`/recipes/${id(7)}`);
  });
});

describe("Reordering ingredients (SNW-1458)", () => {
  it("moves a row with the buttons and with Alt+arrow, and saves the new order", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    const saved = await seedRecipe(test, "Condita", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }, { foodId: OLIO.id, quantity: quantity(10, "g") }], 8);
    const user = userEvent.setup();
    await openAt(`/recipes/${saved.id}`, test);
    const names = () => screen.getAllByText(/finta|finto/, { selector: "span[class*=ingredientName]" }).map((n) => n.textContent);
    await screen.findByText("Pasta finta", { selector: "span" });
    expect(names()).toEqual(["Pasta finta", "Olio finto"]);
    expect((screen.getByRole("button", { name: "Sposta su Pasta finta" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Sposta su Olio finto" }));
    expect(names()).toEqual(["Olio finto", "Pasta finta"]);
    screen.getByRole("button", { name: "Sposta giù Olio finto" }).focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(names()).toEqual(["Pasta finta", "Olio finto"]);
    await user.click(screen.getByRole("button", { name: "Sposta su Olio finto" }));
    expect(names()).toEqual(["Olio finto", "Pasta finta"]);
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText(/Salvato/);
    const stored = (await test.runtime.data.store.list("recipes"))[0]?.data as { ingredients: { foodId: string }[] };
    expect(stored.ingredients.map((i) => i.foodId)).toEqual([OLIO.id, PASTA.id]);
  });
});

describe("Role of a recipe (SNW-1015)", () => {
  it("offers the role of the main food and applies it on one tap", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso finto", role: "C" });
    await seedFood(test, riso);
    const saved = await seedRecipe(test, "Riso bianco", 1, [{ foodId: riso.id, quantity: quantity(100, "g") }], 9);
    const user = userEvent.setup();
    await openAt(`/recipes/${saved.id}`, test);
    await user.click(await screen.findByText("Tempo, procedimento e ruolo nel piano"));
    await user.click(screen.getByRole("button", { name: /Usa il ruolo dell'alimento principale: Carboidrati/ }));
    expect((screen.getByLabelText("Ruolo nel piano") as HTMLSelectElement).value).toBe("C");
    expect(screen.queryByRole("button", { name: /Usa il ruolo dell'alimento principale/ })).toBeNull();
  });
});
