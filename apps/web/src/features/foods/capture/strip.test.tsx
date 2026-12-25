import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { food, openAt, seedFood } from "../test-support";

/*
  The strip of ways in at the top of the food editor: Photo and the AI fill.
  The Foods list keeps only «Add a food» and a one-tap «Photo».
*/

describe("the Foods list", () => {
  it("has only «Add a food» and «Photo», no grid of buttons", async () => {
    await openAt("/foods", await createTestRuntime());
    expect((await screen.findByRole("link", { name: "Aggiungi alimento" })).getAttribute("href")).toBe("/foods/new");
    expect(screen.getByRole("link", { name: "Scansiona un prodotto" }).getAttribute("href")).toBe("/foods/photo");
    for (const gone of ["Scansiona codice", "Foto con AI", "Manuale"]) expect(screen.queryByRole("link", { name: gone })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scrivi il codice" })).toBeNull();
  });
});

describe("the strip in the editor of a new food", () => {
  it("shows only Photo and Fill in with AI (the typed code lives in the photo screen, the description in the AI sheet); Photo and the shortcut beside the barcode open the one photo screen", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", await createTestRuntime());
    await screen.findByRole("region", { name: "Aggiungi alimento da" });
    for (const name of ["Foto o galleria", "Compila con AI"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    for (const gone of ["Scrivi il codice", "Descrivi con AI"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Foto$/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Scansiona" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
    await router.navigate("/foods/new");
    await user.click(await screen.findByRole("button", { name: "Foto o galleria" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
  });

  it("has a «Photo of the label» button in the values panel that opens the photo screen already on the label, with the form as it is", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", await createTestRuntime());
    await user.type(await screen.findByLabelText("Nome"), "Biscotti");
    await user.click(screen.getByRole("button", { name: "Foto dell'etichetta" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
    const state = router.state.location.state as { mode: string; entry: { form: { name: string } } };
    expect(state.mode).toBe("label");
    expect(state.entry.form.name).toBe("Biscotti");
  });
});

describe("the strip in the editor of a stored food", () => {
  it("only offers what updates it: Photo and Fill in with AI", async () => {
    const test = await createTestRuntime();
    const riso = food({ name: "Riso" });
    await seedFood(test, riso);
    await openAt(`/foods/${riso.id}`, test);
    await screen.findByRole("region", { name: "Aggiorna da" });
    expect(screen.getByRole("button", { name: "Foto o galleria" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Compila con AI" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scrivi il codice" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Descrivi con AI" })).toBeNull();
  });
});
