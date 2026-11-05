import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { food, openAt, seedFood } from "../test-support";

/*
  The strip of ways in at the top of the food editor: Photo first, then the typed code, the description and the AI fill.
  The Foods list keeps only «Add a food» and a one-tap «Photo».
*/

const path = (router: Awaited<ReturnType<typeof openAt>>["router"]): string => router.state.location.pathname + router.state.location.search + router.state.location.hash;

describe("the Foods list", () => {
  it("has only «Add a food» and «Photo», no grid of buttons", async () => {
    await openAt("/foods", await createTestRuntime());
    expect((await screen.findByRole("link", { name: "Aggiungi alimento" })).getAttribute("href")).toBe("/foods/new");
    expect(screen.getByRole("link", { name: "Foto" }).getAttribute("href")).toBe("/foods/photo");
    for (const gone of ["Scansiona codice", "Foto con AI", "Manuale"]) expect(screen.queryByRole("link", { name: gone })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scrivi il codice" })).toBeNull();
  });
});

describe("the strip in the editor of a new food", () => {
  it("shows Photo, Type the code, Describe with AI and Fill in with AI; Photo and the shortcut beside the barcode open the one photo screen", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", await createTestRuntime());
    await screen.findByRole("region", { name: "Aggiungi alimento da" });
    for (const name of ["Foto o galleria", "Scrivi il codice", "Descrivi con AI", "Compila con AI"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Foto$/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Scansiona" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
    await router.navigate("/foods/new");
    await user.click(await screen.findByRole("button", { name: "Foto o galleria" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
  });

  it("types a code: a wrong check digit is explained, a valid one (leading zero kept) opens Open Food Facts", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", await createTestRuntime());
    await user.click(await screen.findByRole("button", { name: "Scrivi il codice" }));
    const field = screen.getByLabelText("Codice a barre (EAN o UPC)");
    await user.type(field, "8001234567890");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    expect(screen.getByText(/L'ultima cifra non torna/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods/new");
    await user.clear(field);
    await user.type(field, "8001234567897");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/off/8001234567897"));
  });

  it("describes a food: the line becomes name and description and the AI sheet opens over the editor; closing it leaves them", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods/new", await createTestRuntime());
    await user.click(await screen.findByRole("button", { name: "Descrivi con AI" }));
    const field = screen.getByLabelText("Descrivi l'alimento");
    const go = field.closest("form")?.querySelector("button[type=submit]") as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.type(field, "yogurt greco 0% da 170 g");
    await user.click(go);
    await waitFor(() => expect(path(router)).toContain("#ai-fill"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await router.navigate(path(router).replace("#ai-fill", ""), { replace: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("yogurt greco 0% da 170 g");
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
