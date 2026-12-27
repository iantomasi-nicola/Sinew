import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planItemToData } from "@sinew/data";
import { createFood, createPlanItem } from "@sinew/domain";
import { day, FOODS, ID, ledger, must, NOON, open, PANTRY, put, qty, seed, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";

/*
  Same synthetic week as the Shopping tests (Monday 2 Nov 2026 is «today»): at home 100 g of pasta, 2 eggs (120 g), 500 ml of milk.
  The plan reserves 100 g of pasta (240 g needed), 120 g of eggs (300 g needed), 250 ml of milk; it misses 140 g of pasta,
  180 g of eggs and 300 g of sauce.
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rowOf = (name: string): HTMLElement => {
  const li = screen.getByText(name).closest("li");
  if (li === null) throw new Error(`no row for ${name}`);
  return li;
};

/** Opens the sheet of one thing that happened to the food («Ho usato») from the food page and returns it. */
async function openEntry(name: string): Promise<ReturnType<typeof within>> {
  await userEvent.click(screen.getByRole("link", { name }));
  return within(await screen.findByRole("dialog"));
}

describe("Pantry", () => {
  it("shows each food's stock from the ledger, what the plan reserves and what is missing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/pantry", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect(rowOf("Pasta di prova").textContent).toMatch(/100\sg/);
    expect(rowOf("Pasta di prova").textContent).toMatch(/Riservato dal piano: 100\sg/);
    expect(rowOf("Pasta di prova").textContent).toMatch(/Da comprare: 140\sg/);
    // The pasta (100 g) is taken by Monday's lunch: by the plan it runs out that day. The milk (500 ml) outlasts the plan: no date.
    expect(rowOf("Pasta di prova").textContent).toMatch(/Secondo il piano finisce il 2 nov/);
    expect(rowOf("Latte di prova").textContent).not.toMatch(/finisce/);
    expect(rowOf("Uova di prova").textContent).toMatch(/120\sg/);
    expect(rowOf("Uova di prova").textContent).toMatch(/Riservato dal piano: 120\sg/);
    expect(rowOf("Uova di prova").textContent).toMatch(/Da comprare: 180\sg/);
    expect(rowOf("Latte di prova").textContent).toMatch(/500\sml/);
    expect(rowOf("Latte di prova").textContent).toMatch(/Riservato dal piano: 250\sml/);
    expect(rowOf("Latte di prova").textContent).not.toMatch(/Da comprare/);
    expect(rowOf("Sugo di prova").textContent).toMatch(/Da comprare: 300\sg/);
  });

  it("shows the Nutri-Score letter of a food that has one and nothing for the others (SNW-552)", async () => {
    const test = await createTestRuntime();
    const pasta = FOODS[0];
    if (pasta === undefined) throw new Error("fixture");
    const scored = createFood({ id: pasta.id, name: pasta.name, basis: pasta.basis, per100: { kcal: 100, protein: 5, carbs: 10, fat: 3 }, source: "user", nutriScore: { grade: "b", source: "user" } });
    if (!scored.ok) throw new Error("fixture");
    await seed(test, { foods: [scored.value, ...FOODS.slice(1)], movements: PANTRY });
    await open("/pantry", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect(within(rowOf("Pasta di prova")).getByLabelText("Nutri-Score B")).toBeTruthy();
    expect(within(rowOf("Pasta di prova")).queryAllByLabelText(/Nutri-Score/)).toHaveLength(1);
  });

  it("the Delete key on a food's name marks it finished, with Annulla, and does nothing for a food with nothing at home (SNW-1602)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/pantry", test);
    await waitFor(() => rowOf("Latte di prova"));
    const start = (await ledger(test)).length;
    within(rowOf("Sugo di prova")).getByRole("link", { name: "Sugo di prova" }).focus();
    await userEvent.keyboard("{Delete}");
    expect((await ledger(test)).length).toBe(start);

    within(rowOf("Latte di prova")).getByRole("link", { name: "Latte di prova" }).focus();
    await userEvent.keyboard("{Delete}");
    await waitFor(async () => expect((await ledger(test)).length).toBe(start + 1));
    expect(await screen.findByText(/Latte di prova: finito/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await ledger(test)).length).toBe(start + 2));
  });

  it("projects the stock to a day the person chooses, beyond the week, and says when each food runs out (SNW-622)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    // 500 ml of milk: the plan takes 250 on 3 Nov, then 250 on 14 Nov and 250 on 15 Nov. It runs out on the 15th, well past the 7-day window.
    for (const [n, d] of [[61, "2026-11-14"], [62, "2026-11-15"]] as const) {
      const item = must(createPlanItem({ id: uuid(n), day: day(d), slot: "snack", ref: { kind: "food", foodId: ID.milk, quantity: qty(250, "ml") } }));
      await put(test, "plan_items", item.id, planItemToData(item));
    }
    await open("/pantry", test);
    await waitFor(() => rowOf("Latte di prova"));
    expect(rowOf("Latte di prova").textContent).not.toMatch(/finisce/);

    // The search comes first; the day to project to waits in a closed section until it is asked for (Q4).
    const details = screen.getByText("Cosa avrò il…").closest("details");
    expect(details?.open).toBe(false);
    const search = screen.getByLabelText("Cerca un alimento");
    const field = screen.getByLabelText("Proiezione al giorno");
    expect(search.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(screen.getByText("Cosa avrò il…"));
    await userEvent.type(field, "2026-11-20");
    await waitFor(() => expect(rowOf("Latte di prova").textContent).toMatch(/Secondo il piano finisce il 15 nov/));
    expect(screen.getByText(/prossimi 19 giorni/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Torna a 7 giorni" }));
    await waitFor(() => expect(rowOf("Latte di prova").textContent).not.toMatch(/finisce/));
  });

  it("explains an empty pantry and a search without results", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: [] });
    await open("/pantry", test);
    expect(await screen.findByText("Non ci sono ancora alimenti")).toBeTruthy();
    cleanup();

    const withFoods = await createTestRuntime();
    await seed(withFoods, { foods: FOODS.slice(0, 1) });
    await open("/pantry", withFoods);
    expect(await screen.findByText("La dispensa è vuota")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Cerca un alimento"), "zzz");
    expect(await screen.findByText("Nessun alimento corrisponde a «zzz».")).toBeTruthy();
    await userEvent.clear(screen.getByLabelText("Cerca un alimento"));
    await userEvent.type(screen.getByLabelText("Cerca un alimento"), "pasta");
    expect(await screen.findByText("Pasta di prova")).toBeTruthy();
  });

  it("corrects the stock by what was counted, as a movement, and refuses to waste more than there is", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    const start = (await ledger(test)).length;

    // Counted 250 g where the ledger says 100 g: a correction of +150 g.
    let sheet = await openEntry("Ho contato");
    await userEvent.type(sheet.getByLabelText("Quantità"), "250");
    await userEvent.click(sheet.getByRole("button", { name: "Aggiorna la scorta" }));
    expect(await screen.findByText("Scorta corretta.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/250\sg/));
    const added = (await ledger(test)).filter((m) => m.data["kind"] === "correction-add" && m.data["foodId"] === ID.pasta && m.id !== ID.stockPasta);
    expect(added).toHaveLength(1);
    expect(added[0]?.data["quantity"]).toEqual({ amount: 150, unit: "g" });
    expect(await ledger(test)).toHaveLength(start + 1);

    // Counted the same again: nothing to correct, nothing written.
    sheet = await openEntry("Ho contato");
    await userEvent.type(sheet.getByLabelText("Quantità"), "250");
    await userEvent.click(sheet.getByRole("button", { name: "Aggiorna la scorta" }));
    expect(await sheet.findByText("La scorta è già questa: nessuna correzione necessaria.")).toBeTruthy();
    expect(await ledger(test)).toHaveLength(start + 1);

    // Counted 60 g: a correction of -190 g.
    await userEvent.clear(sheet.getByLabelText("Quantità"));
    await userEvent.type(sheet.getByLabelText("Quantità"), "60");
    await userEvent.click(sheet.getByRole("button", { name: "Aggiorna la scorta" }));
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/60\sg/));
    expect((await ledger(test)).filter((m) => m.data["kind"] === "correction-remove")[0]?.data["quantity"]).toEqual({ amount: 190, unit: "g" });

    // Waste cannot exceed what is at home.
    sheet = await openEntry("Spreco");
    await userEvent.type(sheet.getByLabelText("Quantità"), "100");
    await userEvent.click(sheet.getByRole("button", { name: "Registra lo spreco" }));
    expect(await sheet.findByText("Non puoi togliere più di quello che hai in casa.")).toBeTruthy();
    expect((await ledger(test)).filter((m) => m.data["kind"] === "waste")).toHaveLength(0);
    await userEvent.clear(sheet.getByLabelText("Quantità"));
    await userEvent.type(sheet.getByLabelText("Quantità"), "10");
    await userEvent.click(sheet.getByRole("button", { name: "Registra lo spreco" }));
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/50\sg/));
  });

  it("«I used it» takes a quantity off the stock as a consumption movement, and the undo is a reversal", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    let sheet = await openEntry("Ho usato");
    await userEvent.type(sheet.getByLabelText("Quantità"), "30");
    await userEvent.click(sheet.getByRole("button", { name: "Registra l'uso" }));
    expect(await screen.findByText("Consumo registrato.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/70\sg/));
    const used = (await ledger(test)).filter((m) => m.data["kind"] === "consumption" && m.data["foodId"] === ID.pasta);
    expect(used).toHaveLength(1);
    expect(used[0]?.data["quantity"]).toEqual({ amount: 30, unit: "g" });

    // More than is at home is refused and writes nothing.
    sheet = await openEntry("Ho usato");
    await userEvent.type(sheet.getByLabelText("Quantità"), "500");
    await userEvent.click(sheet.getByRole("button", { name: "Registra l'uso" }));
    expect(await sheet.findByText("Non puoi togliere più di quello che hai in casa.")).toBeTruthy();
    expect((await ledger(test)).filter((m) => m.data["kind"] === "consumption" && m.data["foodId"] === ID.pasta)).toHaveLength(1);
    await userEvent.click(sheet.getByRole("button", { name: "Chiudi" }));

    await userEvent.click(screen.getByText(/Storico \(/));
    await userEvent.click(screen.getByRole("button", { name: /^Annulla Consumo/ }));
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/100\sg/));
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);
  });

  it("orders and filters the list, and remembers the choice after a reload", async () => {
    localStorage.removeItem("sinew.pantry.view");
    const test = await createTestRuntime();
    await seed(test);
    await open("/pantry", test);
    await waitFor(() => rowOf("Pasta di prova"));
    const names = (): string[] => screen.getAllByRole("link").filter((a) => (a.getAttribute("href") ?? "").startsWith("/pantry/")).map((a) => a.textContent ?? "");

    expect(names()).toEqual(["Latte di prova", "Pasta di prova", "Sugo di prova", "Uova di prova"]);
    await userEvent.selectOptions(screen.getByLabelText("Ordina"), "za");
    expect(names()).toEqual(["Uova di prova", "Sugo di prova", "Pasta di prova", "Latte di prova"]);
    // Most stock first: milk 500, eggs 120 g, pasta 100 g, sauce 0.
    await userEvent.selectOptions(screen.getByLabelText("Ordina"), "quantity");
    expect(names()).toEqual(["Latte di prova", "Uova di prova", "Pasta di prova", "Sugo di prova"]);
    // Low stock first: most missing first (sauce 300 g, eggs 180 g, pasta 140 g), milk is covered.
    await userEvent.selectOptions(screen.getByLabelText("Ordina"), "low");
    expect(names()).toEqual(["Sugo di prova", "Uova di prova", "Pasta di prova", "Latte di prova"]);

    const filters = within(screen.getByRole("group", { name: "Mostra solo" }));
    await userEvent.click(filters.getByRole("button", { name: "In casa" }));
    expect(names()).toEqual(["Uova di prova", "Pasta di prova", "Latte di prova"]);
    await userEvent.click(filters.getByRole("button", { name: "Da comprare" }));
    expect(names()).toEqual(["Sugo di prova", "Uova di prova", "Pasta di prova"]);
    await userEvent.click(filters.getByRole("button", { name: "Riservato" }));
    expect(names()).toEqual(["Uova di prova", "Pasta di prova", "Latte di prova"]);

    cleanup();
    await open("/pantry", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect((screen.getByLabelText("Ordina") as HTMLSelectElement).value).toBe("low");
    expect(screen.getByRole("button", { name: "Riservato" }).getAttribute("aria-pressed")).toBe("true");
    expect(names()).toEqual(["Uova di prova", "Pasta di prova", "Latte di prova"]);
    localStorage.removeItem("sinew.pantry.view");
  });

  it("falls back to the default view when what is saved is not a view", async () => {
    localStorage.setItem("sinew.pantry.view", "{\"sort\":\"nonsense\"}");
    const test = await createTestRuntime();
    await seed(test);
    await open("/pantry", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect((screen.getByLabelText("Ordina") as HTMLSelectElement).value).toBe("az");
    localStorage.removeItem("sinew.pantry.view");
  });

  it("counts in packs through the declared pack size", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    // I bought 2 packs outside the list: 2 x 500 g on top of the 100 g at home.
    const sheet = await openEntry("Ho comprato");
    // The pasta is sold in packs: the purchase starts as one pack, in packs, to be changed only when it was not one.
    expect((sheet.getByLabelText("Quantità") as HTMLInputElement).value).toBe("1");
    expect((sheet.getByLabelText("Unità") as HTMLSelectElement).value).toBe("pack");
    await userEvent.clear(sheet.getByLabelText("Quantità"));
    await userEvent.type(sheet.getByLabelText("Quantità"), "2");
    await userEvent.click(sheet.getByRole("button", { name: "Registra l'acquisto" }));
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/1,1\skg/));
  });

  it("lists every movement and undoes one with a reversal, never by editing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, "stock_movements", uuid(80), { id: uuid(80), foodId: ID.pasta, day: "2026-11-02", kind: "waste", quantity: { amount: 30, unit: "g" } });
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/70\sg/));

    await userEvent.click(screen.getByText("Storico (2)"));
    await userEvent.click(screen.getByRole("button", { name: /Annulla Spreco 30\sg/ }));
    await waitFor(() => expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/100\sg/));
    // The waste is still in the history, marked as undone, and now there is an undo movement next to it.
    expect(screen.getByText("Storico (3)")).toBeTruthy();
    expect(screen.getAllByText(/· annullato/)).toHaveLength(1);
    const all = await ledger(test);
    expect(all.find((m) => m.id === uuid(80))?.data["kind"]).toBe("waste");
    expect(all.filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);
    // The undone movement has no undo button any more.
    expect(screen.queryByRole("button", { name: /Annulla Spreco/ })).toBeNull();
  });

  it("shows what was eaten beyond the recorded stock instead of hiding it or going negative", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, "stock_movements", uuid(81), { id: uuid(81), foodId: ID.pasta, day: "2026-11-02", kind: "consumption", quantity: { amount: 300, unit: "g" } });
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    // 100 g at home, 300 g eaten: 0 at home and 200 g nobody bought.
    await waitFor(() => expect(screen.getByText("Consumato oltre la scorta registrata").nextElementSibling?.textContent).toMatch(/200\sg/));
    expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/^0\sg$/);
  });

  it("does not write the stock twice on the food page when the plan reserves all of it", async () => {
    const test = await createTestRuntime();
    await seed(test);
    // 100 g at home, and the plan needs 240 g: all 100 g are reserved, so the figure is said once («In casa») and the reserve says «Tutto».
    await open(`/pantry/${ID.pasta}`, test);
    await screen.findByRole("heading", { level: 1, name: "Pasta di prova" });
    await waitFor(() => expect(screen.getByText("Riservato dal piano").nextElementSibling?.textContent).toBe("Tutto"));
    expect(screen.getByText("In casa").nextElementSibling?.textContent).toMatch(/100\sg/);
  });

  it("says when a food does not exist", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/pantry/${uuid(999)}`, test);
    expect(await screen.findByRole("heading", { level: 1, name: "Alimento non trovato" })).toBeTruthy();
    // The way back is the up link in the page header, above the title.
    const header = screen.getByRole("heading", { level: 1 }).closest("header");
    expect(within(header as HTMLElement).getByRole("link", { name: "Dispensa" }).getAttribute("href")).toBe("/pantry");
  });
});
