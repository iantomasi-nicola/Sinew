import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { openAt } from "../test-support";
import { describeTarget, offSearchPath } from "./nav";

const path = (router: Awaited<ReturnType<typeof openAt>>["router"]): string => router.state.location.pathname + router.state.location.search + router.state.location.hash;

describe("quick add (pure)", () => {
  it("builds the search address with the typed text, encoded, or the plain page", () => {
    expect(offSearchPath("")).toBe("/foods/off");
    expect(offSearchPath("  latte & miele ")).toBe("/foods/off?q=latte%20%26%20miele");
  });

  it("describes a food as name and description of a new draft, one line, and opens the AI sheet", () => {
    const target = describeTarget("  yogurt   greco\n0% da 170 g ");
    expect(target.to).toBe("/foods/new#ai-fill");
    expect(target.state.draft.form.name).toBe("yogurt greco 0% da 170 g");
    expect(target.state.draft.form.description).toBe("yogurt greco 0% da 170 g");
    expect(target.state.draft.form.per100.kcal).toBe("");
    expect(target.state.draft.origin).toBeNull();
  });
});

describe("quick add (on the Foods page)", () => {
  it("shows the six buttons as links or buttons, with no separate «New food» button", async () => {
    await openAt("/foods", await createTestRuntime());
    const scan = await screen.findByRole("link", { name: "Scansiona codice" });
    expect(scan.getAttribute("href")).toBe("/foods/scan");
    expect(screen.getByRole("link", { name: "Foto con AI" }).getAttribute("href")).toBe("/foods/photo");
    expect(screen.getByRole("link", { name: "Open Food Facts" }).getAttribute("href")).toBe("/foods/off");
    expect(screen.getByRole("link", { name: "Manuale" }).getAttribute("href")).toBe("/foods/new");
    expect(screen.getByRole("button", { name: "Scrivi il codice" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Descrivi con AI" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Nuovo alimento" })).toBeNull();
  });

  it("types a code: a wrong check digit is explained, a valid one (leading zero kept) opens Open Food Facts", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods", await createTestRuntime());
    await user.click(await screen.findByRole("button", { name: "Scrivi il codice" }));
    const field = screen.getByLabelText("Codice a barre (EAN o UPC)");
    await user.type(field, "8001234567890");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    expect(screen.getByText(/L'ultima cifra non torna/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods");
    await user.clear(field);
    await user.type(field, "8001234567897");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/off/8001234567897"));
  });

  it("describes a food: the editor of a new food opens with the text filled in and the AI sheet open; Back closes only the sheet", async () => {
    const user = userEvent.setup();
    const { router } = await openAt("/foods", await createTestRuntime());
    await user.click(await screen.findByRole("button", { name: "Descrivi con AI" }));
    const go = screen.getByRole("button", { name: "Compila con AI" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.type(screen.getByLabelText("Descrivi l'alimento"), "yogurt greco 0% da 170 g");
    await user.click(go);
    await waitFor(() => expect(path(router)).toBe("/foods/new#ai-fill"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await router.navigate(path(router).replace("#ai-fill", ""), { replace: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("yogurt greco 0% da 170 g");
  });

  it("passes the typed search to Open Food Facts", async () => {
    const user = userEvent.setup();
    await openAt("/foods?q=latte", await createTestRuntime());
    expect((await screen.findByRole("link", { name: "Open Food Facts" })).getAttribute("href")).toBe("/foods/off?q=latte");
    expect(user).toBeTruthy();
  });
});
