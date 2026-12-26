import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { food, id, openAt, quantity, seedFood, seedRecipe } from "./test-support";

const KEEP = id(1);
const DROP = id(2);

async function seed() {
  const test = await createTestRuntime();
  await seedFood(test, food({ id: KEEP, name: "Riso" }));
  await seedFood(test, food({ id: DROP, name: "Riso (doppione)" }));
  await seedRecipe(test, "Risotto", 2, [{ foodId: DROP, quantity: quantity(100, "g") }], 3);
  return test;
}

describe("merging two foods (SNW-337)", () => {
  it("suggests the likely duplicate, shows what would move, and changes nothing until confirmed", async () => {
    const test = await seed();
    const user = userEvent.setup();
    await openAt(`/foods/${KEEP}/merge`, test);
    await user.type(await screen.findByLabelText("Cerca un alimento da unire"), "doppione");
    await user.click(await screen.findByRole("link", { name: "Riso (doppione)" }));
    expect(await screen.findByText("Resta: Riso")).toBeTruthy();
    expect(screen.getByText("Sparisce: Riso (doppione)")).toBeTruthy();
    expect(screen.getByText("1 nelle ricette")).toBeTruthy();
    expect((await test.runtime.data.store.get({ collection: "foods", id: DROP }))?.deleted).toBe(false);
  });

  it("merges in one write, then Undo gives the duplicate and the recipe back", async () => {
    const test = await seed();
    const user = userEvent.setup();
    const { router } = await openAt(`/foods/${KEEP}/merge?with=${DROP}`, test);
    await user.click(await screen.findByRole("button", { name: "Unisci" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods"));
    expect((await test.runtime.data.store.get({ collection: "foods", id: DROP }))?.deleted).toBe(true);
    const merged = (await test.runtime.data.store.list("recipes"))[0]?.data as { ingredients: { foodId: string }[] };
    expect(merged.ingredients[0]?.foodId).toBe(KEEP);
    expect(await screen.findByText(/Doppione unito in «Riso»/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await test.runtime.data.store.get({ collection: "foods", id: DROP }))?.deleted).toBe(false));
    const back = (await test.runtime.data.store.list("recipes"))[0]?.data as { ingredients: { foodId: string }[] };
    expect(back.ingredients[0]?.foodId).toBe(DROP);
  });

  it("does not merge a food into itself: it goes back to the picker", async () => {
    const test = await seed();
    await openAt(`/foods/${KEEP}/merge?with=${KEEP}`, test);
    expect(await screen.findByLabelText("Cerca un alimento da unire")).toBeTruthy();
  });
});
