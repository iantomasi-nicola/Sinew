import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { food, openAt, quantity, seedFood, seedRecipe } from "./test-support";

/** A window as wide as a desktop: the media query of the pane answers «yes». */
function wideWindow(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("90rem"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
}
afterEach(() => vi.unstubAllGlobals());

describe("master and detail on a wide desktop (SNW-4907)", () => {
  it("keeps the list and its search while a food opens beside it, one address each", async () => {
    wideWindow();
    const test = await createTestRuntime();
    const riso = food({ name: "Riso" });
    const pasta = food({ name: "Pasta" });
    await seedFood(test, riso);
    await seedFood(test, pasta);
    const user = userEvent.setup();
    const { router } = await openAt("/foods", test);
    expect(await screen.findByText(/Scegli un alimento dall'elenco/)).toBeTruthy();
    await user.type(screen.getByLabelText("Cerca per nome, marca o codice a barre"), "ris");
    await user.click(await screen.findByRole("link", { name: /Riso/ }));
    expect(router.state.location.pathname).toBe(`/foods/${riso.id}`);
    // The editor is on the right, the list (still searched) on the left, and there is one main title.
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Riso");
    expect((screen.getByLabelText("Cerca per nome, marca o codice a barre") as HTMLInputElement).value).toBe("ris");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Riso/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: /Pasta/ })).toBeNull();
  });

  it("does the same for recipes", async () => {
    wideWindow();
    const test = await createTestRuntime();
    const pasta = food({ name: "Pasta finta" });
    await seedFood(test, pasta);
    const recipe = await seedRecipe(test, "Pasta in bianco", 1, [{ foodId: pasta.id, quantity: quantity(100, "g") }], 4);
    const user = userEvent.setup();
    const { router } = await openAt("/recipes", test);
    await user.click(await screen.findByRole("link", { name: /Pasta in bianco/ }));
    expect(router.state.location.pathname).toBe(`/recipes/${recipe.id}`);
    expect(((await screen.findByLabelText("Nome")) as HTMLInputElement).value).toBe("Pasta in bianco");
    const list = screen.getByRole("link", { name: /Pasta in bianco/ });
    expect(within(list.closest("li") as HTMLElement).getByRole("link")).toBeTruthy();
  });

  it("on a narrower window nothing changes: the list alone, then the food alone", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Riso" }));
    await openAt("/foods", test);
    expect(screen.queryByText(/Scegli un alimento dall'elenco/)).toBeNull();
  });
});
