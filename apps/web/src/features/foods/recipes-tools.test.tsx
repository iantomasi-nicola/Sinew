import { recipeFromData } from "@sinew/data";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { food, id, openAt, quantity, seedFood, seedRecipe } from "./test-support";

const PASTA = food({ name: "Pasta finta", per100: { kcal: 350, protein: 12, carbs: 72, fat: 1.5 } });
const OLIO = food({ name: "Olio finto", per100: { kcal: 884, protein: 0, carbs: 0, fat: 100 } });
const MISTERO = food({ name: "Mistero finto", per100: { kcal: null, protein: 10 } });

describe("scaling the servings of a recipe", () => {
  it("changes the servings and every quantity in the same proportion, and saves them", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    await seedFood(test, OLIO);
    const recipe = await seedRecipe(test, "Pasta all'olio", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }, { foodId: OLIO.id, quantity: quantity(10, "g") }], 700);
    const user = userEvent.setup();
    await openAt(`/recipes/${recipe.id}`, test);
    await user.click(await screen.findByText("Cambia le porzioni"));
    await user.type(screen.getByLabelText("Scala a"), "5");
    await user.click(screen.getByRole("button", { name: "Scala gli ingredienti" }));
    await waitFor(() => expect((screen.getByLabelText("Porzioni") as HTMLInputElement).value).toBe("5"));
    const quantities = screen.getAllByLabelText("Quantità").map((q) => (q as HTMLInputElement).value);
    expect(quantities).toEqual(["500", "25"]);
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta all'olio»");
    const saved = recipeFromData((await test.runtime.data.store.list("recipes"))[0]?.data);
    expect(saved.ok && saved.value.servings).toBe(5);
    expect(saved.ok && saved.value.ingredients.map((i) => i.quantity.amount)).toEqual([500, 25]);
  });

  it("refuses servings that are not a whole number and changes nothing", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const recipe = await seedRecipe(test, "Solo pasta", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }], 700);
    const user = userEvent.setup();
    await openAt(`/recipes/${recipe.id}`, test);
    await user.click(await screen.findByText("Cambia le porzioni"));
    await user.type(screen.getByLabelText("Scala a"), "2,5");
    await user.click(screen.getByRole("button", { name: "Scala gli ingredienti" }));
    expect(await screen.findByText("Scrivi un numero intero di porzioni da 1 a 100")).toBeTruthy();
    expect((screen.getByLabelText("Porzioni") as HTMLInputElement).value).toBe("2");
  });
});

describe("duplicating a recipe", () => {
  it("opens a copy with the same ingredients and writes nothing until it is saved", async () => {
    const test = await createTestRuntime();
    await seedFood(test, PASTA);
    const recipe = await seedRecipe(test, "Solo pasta", 2, [{ foodId: PASTA.id, quantity: quantity(200, "g") }], 700);
    const user = userEvent.setup();
    const { router } = await openAt(`/recipes/${recipe.id}`, test);
    await user.click(await screen.findByRole("link", { name: "Duplica ricetta" }));
    expect(router.state.location.pathname + router.state.location.search).toBe(`/recipes/new?from=${recipe.id}`);
    expect((await screen.findByLabelText("Nome") as HTMLInputElement).value).toBe("Solo pasta (copia)");
    expect((screen.getByLabelText("Quantità") as HTMLInputElement).value).toBe("200");
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Solo pasta (copia)»");
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(2);
  });

  it("says so when the recipe to copy is gone", async () => {
    await openAt(`/recipes/new?from=${id(999)}`, await createTestRuntime());
    expect(await screen.findByText("La ricetta da copiare non c'è più.")).toBeTruthy();
  });
});

describe("order and filter of the list", () => {
  it("orders by calories per serving, keeps the unknown ones last, and filters the ones with missing values", async () => {
    const test = await createTestRuntime();
    for (const f of [PASTA, OLIO, MISTERO]) await seedFood(test, f);
    await seedRecipe(test, "Leggera", 1, [{ foodId: PASTA.id, quantity: quantity(100, "g") }], 700);
    await seedRecipe(test, "Pesante", 1, [{ foodId: PASTA.id, quantity: quantity(200, "g") }, { foodId: OLIO.id, quantity: quantity(20, "g") }], 701);
    await seedRecipe(test, "Ignota", 1, [{ foodId: MISTERO.id, quantity: quantity(100, "g") }], 702);
    const user = userEvent.setup();
    await openAt("/recipes", test);
    const names = (): string[] => screen.getAllByRole("link", { name: /Leggera|Pesante|Ignota/ }).map((a) => a.textContent ?? "");
    await screen.findByText("3 ricette");
    expect(names()).toEqual(["Ignota", "Leggera", "Pesante"]);
    await user.selectOptions(screen.getByLabelText("Ordine"), "kcal-high");
    expect(names()).toEqual(["Pesante", "Leggera", "Ignota"]);
    await user.selectOptions(screen.getByLabelText("Ordine"), "kcal-low");
    expect(names()).toEqual(["Leggera", "Pesante", "Ignota"]);
    const filters = within(screen.getByRole("group", { name: "Mostra" }));
    await user.click(filters.getByRole("button", { name: "Con valori mancanti" }));
    expect(names()).toEqual(["Ignota"]);
    await user.click(filters.getByRole("button", { name: "Con tutti i valori" }));
    expect(names()).toEqual(["Leggera", "Pesante"]);
    await user.click(filters.getByRole("button", { name: "Con tutti i valori" }));
    expect(names()).toEqual(["Leggera", "Pesante", "Ignota"]);
  });

  it("offers the import next to «New recipe»", async () => {
    await openAt("/recipes", await createTestRuntime());
    expect((await screen.findByRole("link", { name: "Importa" })).getAttribute("href")).toBe("/recipes/import");
  });
});
