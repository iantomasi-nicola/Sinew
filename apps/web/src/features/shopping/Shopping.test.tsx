import { extraPurchaseToData, planItemToData, plannedToData, removeRecord, supplementToData } from "@sinew/data";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { FOODS, ID, ledger, MON, NOON, PANTRY, PLAN, PRICES, RECIPE, WED, day, must, open, put, qty, seed, uuid } from "../../test-support/kitchen";
import { priceIdFor, undoMovement } from "../pantry/actions";
import { createPlanItem, createSupplement } from "@sinew/domain";

/*
  The week of the tests (Monday 2 Nov 2026 is «today»), worked out by hand:
    pasta  plan 160 g (Mon, 2 servings) + 80 g (Wed, 1 serving) = 240 g, at home 100 g -> missing 140 g -> 1 pack of 500 g -> 500/1000 * 2.40 = 1.20
    sauce  plan 200 g + 100 g = 300 g, at home 0 -> 1 pack of 400 g -> 1.50
    eggs   plan 2 + 3 pieces = 120 g + 180 g = 300 g, at home 2 pieces = 120 g -> missing 180 g -> 1 pack of 360 g (6 eggs) -> 6 * 0.30 = 1.80
    milk   plan 250 ml, at home 500 ml -> covered, not in the list
    total  1.20 + 1.50 + 1.80 = 4.50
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
  const li = screen.getAllByText(name).find((el) => el.closest("li") !== null && el.closest("dialog") === null && el.closest("details") === null)?.closest("li") ?? null;
  if (li === null) throw new Error(`no row for ${name}`);
  return li;
};
const hasRow = (name: string): boolean => screen.queryAllByText(name).some((el) => el.closest("li") !== null && el.closest("dialog") === null && el.closest("details") === null);

/** Opens the sheet of a row (its name is the link) and returns the sheet. */
async function openRowSheet(name: string): Promise<HTMLElement> {
  await userEvent.click(within(await waitFor(() => rowOf(name))).getByRole("link", { name }));
  return screen.findByRole("dialog");
}

describe("Shopping list", () => {
  it("is built from the plan and the recipes, minus the pantry, in whole packs, with the cost of each row and the total", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);

    const pasta = await waitFor(() => rowOf("Pasta di prova"));
    expect(pasta.textContent).toMatch(/(?=.*1\sconfezione)(?=.*500\sg)/);
    expect(pasta.textContent).toMatch(/Servono 240\sg, la dispensa ne copre 100\sg/);
    expect(pasta.textContent).toMatch(/1,20\s€/);
    expect(rowOf("Sugo di prova").textContent).toMatch(/(?=.*1\sconfezione)(?=.*400\sg)/);
    expect(rowOf("Sugo di prova").textContent).toMatch(/1,50\s€/);
    expect(rowOf("Uova di prova").textContent).toMatch(/(?=.*1\sconfezione)(?=.*360\sg)/);
    expect(rowOf("Uova di prova").textContent).toMatch(/Servono 300\sg, la dispensa ne copre 120\sg/);
    expect(rowOf("Uova di prova").textContent).toMatch(/1,80\s€/);

    // The milk is fully covered by the pantry: not a row, but listed with the reason.
    expect(hasRow("Latte di prova")).toBe(false);
    await userEvent.click(screen.getByText("Già coperti dalla dispensa (1)"));
    expect(screen.getByText("Latte di prova").closest("li")?.textContent).toMatch(/Servono 250\sml, la dispensa ne copre 250\sml/);

    const total = screen.getByText("Totale").parentElement as HTMLElement;
    expect(total.textContent).toMatch(/4,50\s€/);
    expect(total.textContent).toMatch(/prezzo registrato/);
  });

  it("says plainly that the plan is empty, and still offers to add things by hand", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: FOODS });
    await open("/shopping", test);
    expect(await screen.findByText("La lista è vuota")).toBeTruthy();
    expect(screen.getByText(/il piano è vuoto/)).toBeTruthy();
    expect(screen.getByText("Aggiungi alla lista")).toBeTruthy();
  });

  it("ticking a purchase puts it in the pantry, and undoing it brings the row back, again and again", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    const before = (await ledger(test)).length;

    await userEvent.click(screen.getByRole("button", { name: "Comprato: Pasta di prova" }));
    expect(await screen.findByText("Comprato: Pasta di prova. È in dispensa.")).toBeTruthy();
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(false));
    // One purchase of the whole pack, with what the pack cost; nothing else was written to the ledger.
    const afterBuy = await ledger(test);
    expect(afterBuy).toHaveLength(before + 1);
    const purchase = afterBuy.find((m) => m.data["kind"] === "purchase");
    expect(purchase?.data["quantity"]).toEqual({ amount: 500, unit: "g" });
    expect(purchase?.data["paid"]).toEqual({ minor: 120, currency: "EUR" });
    expect(purchase?.data["day"]).toBe("2026-11-02");

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(true));
    expect(rowOf("Pasta di prova").textContent).toMatch(/(?=.*1\sconfezione)(?=.*500\sg)/);
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);

    // A second device undoes the same purchase from stale data: it writes the same record, not a second undo.
    const rows = await test.runtime.data.store.list("stock_movements");
    expect(rows.filter((r) => (r.data as Record<string, unknown>)["kind"] === "reversal")).toHaveLength(1);
    await undoMovement(test.runtime.data.ctx, [], { id: purchase?.id ?? "", foodId: ID.pasta }, MON);
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);

    // Buy again: a new purchase (not the old record brought back to life), and the list is consistent.
    await userEvent.click(screen.getByRole("button", { name: "Comprato: Pasta di prova" }));
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(false));
    expect((await ledger(test)).filter((m) => m.data["kind"] === "purchase")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(true));
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(2);
    expect(screen.getByText("Totale").parentElement?.textContent).toMatch(/4,50\s€/);
  });

  it("records what was really bought: more packs and the price paid, which becomes the price entered by the person", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    const form = within(await openRowSheet("Pasta di prova"));
    const amount = form.getByLabelText("Quantità comprata");
    await userEvent.clear(amount);
    await userEvent.type(amount, "2");
    await userEvent.type(form.getByLabelText("Quanto hai pagato, in euro"), "4,50");
    await userEvent.click(form.getByRole("button", { name: "Registra l'acquisto" }));

    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(false));
    const purchase = (await ledger(test)).find((m) => m.data["kind"] === "purchase");
    // Two packs of 500 g really bought and 4.50 really paid, not the one pack at 2.40 the list proposed.
    expect(purchase?.data["quantity"]).toEqual({ amount: 1000, unit: "g" });
    expect(purchase?.data["paid"]).toEqual({ minor: 450, currency: "EUR" });
    const prices = await test.runtime.data.store.list("food_prices");
    const price = prices.map((p) => p.data as Record<string, unknown>).find((p) => p["id"] === priceIdFor(ID.pasta));
    expect(price).toMatchObject({ money: { minor: 225, currency: "EUR" }, per: { amount: 1, unit: "pack" }, source: "user" });

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(true));
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);
  });

  it("a partial purchase leaves the rest of the row on the list", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    const form = within(await openRowSheet("Pasta di prova"));
    await userEvent.selectOptions(form.getByLabelText("Unità"), "g");
    const amount = form.getByLabelText("Quantità comprata");
    await userEvent.clear(amount);
    await userEvent.type(amount, "100");
    await userEvent.click(form.getByRole("button", { name: "Registra l'acquisto" }));

    expect(await screen.findByText("Comprato: Pasta di prova, ma non tutto. Ne manca ancora in lista.")).toBeTruthy();
    const purchase = (await ledger(test)).find((m) => m.data["kind"] === "purchase");
    expect(purchase?.data["quantity"]).toEqual({ amount: 100, unit: "g" });
    // No total typed: nothing is written down as paid.
    expect(purchase?.data["paid"]).toBeUndefined();
    // 240 g needed, 200 g at home now: 40 g still missing -> one pack.
    await waitFor(() => expect(rowOf("Pasta di prova").textContent).toMatch(/la dispensa ne copre 200\sg/));
    expect(rowOf("Pasta di prova").textContent).toMatch(/(?=.*1\sconfezione)(?=.*500\sg)/);
  });

  it("refuses a quantity that is not a quantity, without writing anything", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    const form = within(await openRowSheet("Pasta di prova"));
    await userEvent.clear(form.getByLabelText("Quantità comprata"));
    await userEvent.click(form.getByRole("button", { name: "Registra l'acquisto" }));
    expect(await form.findByText("Scrivi la quantità comprata.")).toBeTruthy();
    await userEvent.type(form.getByLabelText("Quantità comprata"), "1");
    await userEvent.type(form.getByLabelText("Quanto hai pagato, in euro"), "abc");
    await userEvent.click(form.getByRole("button", { name: "Registra l'acquisto" }));
    expect(await form.findByText("Scrivi un prezzo come 2,40.")).toBeTruthy();
    expect((await ledger(test)).filter((m) => m.data["kind"] === "purchase")).toHaveLength(0);
  });

  it("shares the list as text, by aisle, and says when it was copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    await userEvent.click(screen.getByRole("button", { name: "Condividi la lista" }));
    expect(await screen.findByText("Lista copiata: incollala dove vuoi.")).toBeTruthy();
    const text = String(writeText.mock.calls[0]?.[0]).replace(/[^\S\n]/g, " ");
    expect(text).toMatch(/^Lista della spesa\n\n/);
    expect(text).toContain("- Pasta di prova: 1 confezione (500 g)");
    expect(text).toContain("- Uova di prova: 1 confezione (360 g)");
    expect(text).not.toContain("Latte di prova");
  });

  it("keeps the purchases of today in a section that undoes them even after a reload", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await userEvent.click(await screen.findByRole("button", { name: "Comprato: Sugo di prova" }));
    await waitFor(() => expect(hasRow("Sugo di prova")).toBe(false));
    cleanup();

    await open("/shopping", test);
    await userEvent.click(await screen.findByText("Comprati oggi (1)"));
    await userEvent.click(screen.getByRole("button", { name: "Annulla l'acquisto di Sugo di prova" }));
    await waitFor(() => expect(hasRow("Sugo di prova")).toBe(true));
  });

  it("updates by itself when the plan or the stock change", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));

    // Monday lunch for 8 servings (factor 4): pasta 640 + 80 = 720 g, 620 missing -> 2 packs (1 kg) = 2.40; sauce 800 + 100 = 900 g -> 3 packs (1.2 kg) = 4.50.
    const bigger = must(createPlanItem({ id: ID.monLunch, day: MON, slot: "lunch", ref: { kind: "recipe", recipeId: RECIPE.id, servings: 8 } }));
    await put(test, "plan_items", bigger.id, planItemToData(bigger));
    await waitFor(() => expect(rowOf("Pasta di prova").textContent).toMatch(/(?=.*2\sconfezioni)(?=.*1\skg)/));
    expect(rowOf("Pasta di prova").textContent).toMatch(/2,40\s€/);
    expect(rowOf("Sugo di prova").textContent).toMatch(/(?=.*3\sconfezioni)(?=.*1,2\skg)/);
    expect(rowOf("Sugo di prova").textContent).toMatch(/4,50\s€/);

    // Removing the Wednesday lunch: pasta 640 g needed, 540 missing -> still 2 packs; sauce 800 g -> 2 packs (800 g) = 3.00.
    await removeRecord(test.runtime.data.ctx, { collection: "plan_items", id: ID.wedLunch });
    await waitFor(() => expect(rowOf("Sugo di prova").textContent).toMatch(/(?=.*2\sconfezioni)(?=.*800\sg)/));
    expect(rowOf("Sugo di prova").textContent).toMatch(/3,00\s€/);

    // Finding 2 kg of pasta in the cupboard covers it all: the row leaves the list.
    await put(test, "stock_movements", uuid(99), { id: uuid(99), foodId: ID.pasta, day: "2026-11-02", kind: "correction-add", quantity: { amount: 2000, unit: "g" } });
    await waitFor(() => expect(hasRow("Pasta di prova")).toBe(false));
  });

  it("adds a non-food extra with a price, counts it in the total, ticks it and undoes it", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));

    await userEvent.click(screen.getByRole("link", { name: "Aggiungi alla lista" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Prodotto non alimentare" }));
    const form = within(screen.getByRole("dialog"));
    await userEvent.type(form.getByLabelText(/Nome/), "Sacchetti per l'immondizia");
    await userEvent.type(form.getByLabelText(/Prezzo previsto/), "2,50");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi prodotto" }));

    const extra = await waitFor(() => rowOf("Sacchetti per l'immondizia"));
    expect(extra.textContent).toMatch(/2,50\s€/);
    // 4.50 of food + 2.50 expected for the extra, and an expected price is an estimate.
    await waitFor(() => expect(screen.getByText("Totale").parentElement?.textContent).toMatch(/7,00\s€/));
    expect(screen.getByText("Totale").parentElement?.textContent).toMatch(/stimato/);

    await userEvent.click(screen.getByRole("button", { name: "Comprato: Sacchetti per l'immondizia" }));
    await waitFor(() => expect(hasRow("Sacchetti per l'immondizia")).toBe(false));
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Sacchetti per l'immondizia")).toBe(true));
  });

  it("edits an existing extra (name, price, repeat) and lists the bought ones that wait for the next purchase (SNW-842)", async () => {
    const test = await createTestRuntime();
    await seed(test, { ...{ foods: FOODS }, extras: [{ id: uuid(70), name: "Detersivo", cents: 300 }] });
    await open("/shopping", test);
    await waitFor(() => rowOf("Detersivo"));

    await userEvent.click(within(rowOf("Detersivo")).getByRole("link", { name: "Detersivo" }));
    const sheet = within(await screen.findByRole("dialog"));
    await userEvent.clear(sheet.getByLabelText(/Nome/));
    await userEvent.type(sheet.getByLabelText(/Nome/), "Detersivo piatti");
    await userEvent.clear(sheet.getByLabelText(/Prezzo previsto/));
    await userEvent.type(sheet.getByLabelText(/Prezzo previsto/), "3,20");
    await userEvent.type(sheet.getByLabelText(/Ripeti ogni/), "14");
    await userEvent.click(sheet.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rowOf("Detersivo piatti").textContent).toMatch(/3,20\s€/);
    expect(rowOf("Detersivo piatti").textContent).toMatch(/Ogni 14 giorni/);

    // Bought a week ago: it is not on the list, it waits, with the day it comes back (26 Oct + 14 days).
    const purchase = uuid(71);
    await put(test, "extra_purchases", purchase, extraPurchaseToData({ id: purchase, extraId: uuid(70), day: day("2026-10-26") }));
    cleanup();
    await open("/shopping", test);
    await waitFor(() => expect(hasRow("Detersivo piatti")).toBe(false));
    await userEvent.click(await screen.findByText(/In attesa del prossimo acquisto \(1\)/));
    expect(screen.getByText(/Torna in lista il 9 nov/)).toBeTruthy();
    // Still editable from there.
    await userEvent.click(screen.getByRole("link", { name: "Detersivo piatti" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("offers the supplements that are running low as an extra, in one tap, once, with Annulla (SNW-1171)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const low = createSupplement({ id: uuid(80), name: "Vitamina D", times: ["08:00"], stock: 3 });
    const fine = createSupplement({ id: uuid(81), name: "Creatina", times: ["08:00"], stock: 40 });
    await put(test, "supplements", uuid(80), supplementToData(must(low)));
    await put(test, "supplements", uuid(81), supplementToData(must(fine)));
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect(screen.queryByText("Creatina")).toBeNull();
    const offer = await screen.findByText("Vitamina D");
    expect(offer.closest("li")?.textContent).toMatch(/3\sgiorni/);

    await userEvent.click(screen.getByRole("button", { name: "Aggiungi alla lista: Vitamina D" }));
    await waitFor(() => expect(within(rowOf("Vitamina D")).getByRole("button", { name: "Comprato: Vitamina D" })).toBeTruthy());
    // It is an extra now, so it is no longer offered; there is one record, and Annulla takes it away.
    expect(screen.queryByRole("button", { name: "Aggiungi alla lista: Vitamina D" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Comprato: Vitamina D" })).toBeNull());
    expect(await screen.findByRole("button", { name: "Aggiungi alla lista: Vitamina D" })).toBeTruthy();
  });

  it("rejects an extra without a name or with a price that is not a price", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: FOODS });
    await open("/shopping", test);
    await userEvent.click(await screen.findByRole("link", { name: "Aggiungi alla lista" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Prodotto non alimentare" }));
    const form = within(screen.getByRole("dialog"));
    await userEvent.type(form.getByLabelText(/Nome/), "Spugne");
    await userEvent.type(form.getByLabelText(/Prezzo previsto/), "abc");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi prodotto" }));
    expect(await form.findByText("Scrivi un prezzo come 2,50.")).toBeTruthy();
    await userEvent.clear(form.getByLabelText(/Nome/));
    // Without a name there is nothing to add: the button waits for it.
    expect((form.getByRole("button", { name: "Aggiungi prodotto" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await test.runtime.data.store.list("shopping_extras")).toHaveLength(0);
  });

  it("adds a food by hand: it joins the list, a purchase fulfils it, and undoing the purchase brings it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));

    await userEvent.click(screen.getByRole("link", { name: "Aggiungi alla lista" }));
    const form = within(await screen.findByRole("dialog"));
    await userEvent.type(form.getByLabelText("Cerca un alimento"), "latte");
    await userEvent.click(form.getByRole("button", { name: "Latte di prova" }));
    // The milk is sold in packs and was never bought here: it starts as one pack, to be changed only if it is not one.
    expect((form.getByLabelText("Quantità") as HTMLInputElement).value).toBe("1");
    expect((form.getByLabelText("Unità") as HTMLSelectElement).value).toBe("pack");
    await userEvent.clear(form.getByLabelText("Quantità"));
    await userEvent.type(form.getByLabelText("Quantità"), "2");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi Latte di prova" }));

    // 2 packs = 2000 ml wanted today + 250 ml planned on Tuesday; 500 ml at home -> 1750 ml missing -> 2 packs (2 l) = 2 * 1.20.
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(true));
    expect(rowOf("Latte di prova").textContent).toMatch(/(?=.*2\sconfezioni)(?=.*2\sl)/);
    expect(rowOf("Latte di prova").textContent).toMatch(/2,40\s€/);
    expect(rowOf("Latte di prova").textContent).toMatch(/aggiunto a mano/);

    await userEvent.click(screen.getByRole("button", { name: "Comprato: Latte di prova" }));
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(false));
    const wish = (await test.runtime.data.store.list("planned_consumption"))[0];
    expect((wish?.data as Record<string, unknown>)["fulfilledBy"]).toBeTypeOf("string");

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(true));
    expect(rowOf("Latte di prova").textContent).toMatch(/(?=.*2\sconfezioni)(?=.*2\sl)/);
  });

  it("keys on a row: Space ticks it, Delete takes off what was added by hand (with Annulla) and says where a row of the plan comes off (SNW-1601)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const wishId = uuid(99);
    await put(test, "planned_consumption", wishId, plannedToData({ id: wishId, foodId: ID.milk, day: MON, quantity: qty(2000, "ml") }));
    await open("/shopping", test);
    await waitFor(() => rowOf("Latte di prova"));

    // A row that comes from the plan is not removed from here: the screen says where.
    within(rowOf("Pasta di prova")).getByRole("link", { name: "Pasta di prova" }).focus();
    await userEvent.keyboard("{Delete}");
    expect(await screen.findByText(/dal piano/)).toBeTruthy();
    expect(hasRow("Pasta di prova")).toBe(true);

    within(rowOf("Latte di prova")).getByRole("link", { name: "Latte di prova" }).focus();
    await userEvent.keyboard("{Delete}");
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(false));
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(true));

    within(rowOf("Latte di prova")).getByRole("link", { name: "Latte di prova" }).focus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(hasRow("Latte di prova")).toBe(false));
  });

  it("sets a price for a food and the cost follows", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN, movements: PANTRY });
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect(rowOf("Pasta di prova").textContent).toMatch(/senza prezzo/);
    expect(screen.getByText("Totale").parentElement?.textContent).toMatch(/Costo non noto/);

    const sheet = within(await openRowSheet("Pasta di prova"));
    await userEvent.type(sheet.getByLabelText("Prezzo in euro"), "3");
    await userEvent.click(sheet.getByRole("radio", { name: "a confezione" }));
    await userEvent.click(sheet.getByRole("button", { name: "Salva il prezzo" }));
    expect(await sheet.findByText("Prezzo salvato.")).toBeTruthy();
    await userEvent.click(sheet.getByRole("button", { name: "Chiudi" }));
    await waitFor(() => expect(rowOf("Pasta di prova").textContent).toMatch(/3,00\s€/));
    // The other rows still have no price, so the total is a lower bound and says so.
    expect(screen.getByText("Totale").parentElement?.parentElement?.textContent).toMatch(/Mancano 2 prezzi/);
  });

  it("sets aside a row it cannot read and says so, instead of a blank page", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await test.runtime.data.store.write([{ collection: "plan_items", id: uuid(77), data: { nonsense: true }, hlc: `${String(Date.now()).padStart(15, "0")}:000009:e2e`, deleted: false }]);
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    await userEvent.click(screen.getByText("Avvisi (1)"));
    expect(screen.getByText(/Riga illeggibile ignorata \(plan_items\)/)).toBeTruthy();
  });

  it("does not let one food that cannot be counted take the list down", async () => {
    const test = await createTestRuntime();
    // Plans «2 pieces» of a food that declares no piece size: its stock cannot be worked out.
    await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN, movements: PANTRY, prices: PRICES });
    const broken = must(createPlanItem({ id: uuid(60), day: WED, slot: "snack", ref: { kind: "food", foodId: ID.sauce, quantity: qty(2, "piece") } }));
    await put(test, "plan_items", broken.id, planItemToData(broken));
    await open("/shopping", test);
    await waitFor(() => rowOf("Pasta di prova"));
    expect(rowOf("Uova di prova")).toBeTruthy();
    await userEvent.click(screen.getByText("Avvisi (1)"));
    expect(screen.getByText(/Non riesco a calcolare la scorta di Sugo di prova/)).toBeTruthy();
  });

  it("is available in English", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "Shopping list" })).toBeTruthy();
    await waitFor(() => rowOf("Pasta di prova"));
    expect(rowOf("Pasta di prova").textContent).toMatch(/(?=.*1\spack)(?=.*500\sg)/);
    expect(rowOf("Pasta di prova").textContent).toMatch(/€1\.20/);
    expect(screen.getByRole("button", { name: "Bought: Pasta di prova" })).toBeTruthy();
  });
});
