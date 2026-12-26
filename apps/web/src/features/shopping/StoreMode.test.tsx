import { foodToData, shoppingExtraToData, extraPurchaseToData } from "@sinew/data";
import { createFood, createExtraItem } from "@sinew/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOODS, ID, ledger, NOON, PANTRY, PLAN, PRICES, RECIPE, day, must, open, put, qty, seed, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { extraPurchaseIdFor } from "../pantry/actions";

/*
  Today is Monday 2 Nov 2026. The list (see Shopping.test.tsx): pasta 1 pack, sauce 1 pack, eggs 1 pack; milk is covered by the pantry.
  Prices: pasta 1,20 for the pack, sauce 1,50, eggs 1,80.
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

const rowButton = (name: string): HTMLElement => screen.getByRole("button", { name });

describe("Supermarket mode", () => {
  it("shows the rows big and by aisle, a tap puts a row in the cart (a real purchase) and a tap on the cart row puts it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping/store", test);

    expect(await screen.findByRole("heading", { level: 1, name: "Al supermercato" })).toBeTruthy();
    // Two aisles of the fixture, each its own list; the quantity is in front.
    expect(screen.getByRole("list", { name: "Scatolame e secco" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Latticini e uova" })).toBeTruthy();
    const eggs = rowButton("Uova di prova").closest("li") as HTMLElement;
    expect(eggs.textContent).toMatch(/1\sconfezione/);
    expect(screen.getByText("0 nel carrello, 3 da prendere")).toBeTruthy();

    const before = (await ledger(test)).length;
    await userEvent.click(rowButton("Pasta di prova"));
    await screen.findByText("Comprato: Pasta di prova. È in dispensa.");
    expect(await screen.findByText("1 nel carrello, 2 da prendere")).toBeTruthy();
    const purchases = (await ledger(test)).filter((m) => m.data["kind"] === "purchase");
    expect(purchases).toHaveLength(1);
    expect(purchases[0]?.data["quantity"]).toEqual({ amount: 500, unit: "g" });
    expect((await ledger(test)).length).toBe(before + 1);

    // In the cart the row is pressed; tapping it puts it back on the list with one reversal.
    const inCart = await screen.findByRole("button", { name: "Rimetti in lista: Pasta di prova" });
    expect(inCart.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(inCart);
    expect(await screen.findByText("0 nel carrello, 3 da prendere")).toBeTruthy();
    expect((await ledger(test)).filter((m) => m.data["kind"] === "reversal")).toHaveLength(1);
  });

  it("the snackbar undo takes back the last tick", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping/store", test);
    await userEvent.click(await screen.findByRole("button", { name: "Sugo di prova" }));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    expect(await screen.findByText("0 nel carrello, 3 da prendere")).toBeTruthy();
  });

  it("finishing shows what was bought, what is left and the total with the missing prices counted, never a zero", async () => {
    const test = await createTestRuntime();
    // The sauce has no price: its purchase carries no «paid».
    await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN, movements: PANTRY, prices: PRICES.filter((p) => p.foodId !== ID.sauce) });
    await open("/shopping/store", test);

    await userEvent.click(await screen.findByRole("link", { name: "Finisci la spesa" }));
    let sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText("Non hai ancora preso niente.")).toBeTruthy();
    expect(sheet.queryByText("Speso")).toBeNull();
    expect(sheet.getByText("Restano in lista (3)")).toBeTruthy();
    await userEvent.click(sheet.getByRole("button", { name: "Chiudi" }));

    await userEvent.click(await screen.findByRole("button", { name: "Sugo di prova" }));
    await userEvent.click(screen.getByRole("link", { name: "Finisci la spesa" }));
    sheet = within(await screen.findByRole("dialog"));
    // Only a purchase without a price: no total at all.
    expect(sheet.getByText("Nessun prezzo noto: il totale non c'è.")).toBeTruthy();
    expect(sheet.queryByText(/0,00/)).toBeNull();
    await userEvent.click(sheet.getByRole("button", { name: "Chiudi" }));

    await userEvent.click(await screen.findByRole("button", { name: "Pasta di prova" }));
    await userEvent.click(screen.getByRole("link", { name: "Finisci la spesa" }));
    sheet = within(await screen.findByRole("dialog"));
    // 1,20 paid for the pasta + a sauce without a price: a minimum, and it says so.
    expect(sheet.getByText(/1,20\s€/)).toBeTruthy();
    expect(sheet.getByText("Mancano 1 prezzi: il totale è un minimo.")).toBeTruthy();
    expect(sheet.getByText("Comprati (2)")).toBeTruthy();
    expect(sheet.getByText("Restano in lista (1)")).toBeTruthy();
  });
});

describe("Recurring extras", () => {
  const extra = (n: number, name: string, repeat?: number) => must(createExtraItem({ id: uuid(n), name, ...(repeat === undefined ? {} : { repeatEveryDays: repeat }) }));
  async function seedExtras(test: Awaited<ReturnType<typeof createTestRuntime>>, bought: readonly (readonly [number, string])[]) {
    await seed(test);
    for (const e of [extra(90, "Detersivo", 7), extra(91, "Sapone", 30), extra(92, "Sacchetti")]) await put(test, "shopping_extras", e.id, shoppingExtraToData(e));
    for (const [n, dayText] of bought) {
      const id = extraPurchaseIdFor(uuid(n), dayText);
      await put(test, "extra_purchases", id, extraPurchaseToData({ id, extraId: uuid(n), day: day(dayText) }));
    }
  }

  it("a bought extra comes back only when its interval has passed, and says when it was last bought", async () => {
    const test = await createTestRuntime();
    // Detersivo (every 7 days) bought on 25 Oct is due on 2 Nov; Sapone (every 30) bought the same day is not; Sacchetti never bought.
    await seedExtras(test, [[90, "2026-10-25"], [91, "2026-10-25"]]);
    await open("/shopping", test);
    const due = await waitFor(() => screen.getByText("Detersivo").closest("li") as HTMLElement);
    expect(due.textContent).toMatch(/Ogni 7 giorni · Ultimo acquisto: 25 ott/);
    expect(screen.getByText("Sacchetti")).toBeTruthy();
    // Sapone cannot be ticked: it waits (in its own section) instead of being on the list.
    expect(screen.queryByRole("button", { name: "Comprato: Sapone" })).toBeNull();
    expect(screen.getByText(/In attesa del prossimo acquisto \(1\)/)).toBeTruthy();
  });

  it("ticking keeps the extra and writes the purchase of the day beside the older ones; undo removes only today's; a never-bought one is forgotten again", async () => {
    const test = await createTestRuntime();
    await seedExtras(test, [[90, "2026-10-25"]]);
    await open("/shopping", test);

    await userEvent.click(await screen.findByRole("button", { name: "Comprato: Detersivo" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Comprato: Detersivo" })).toBeNull());
    const record = async (dayText: string) => (await test.runtime.data.store.list("extra_purchases")).find((r) => r.id === extraPurchaseIdFor(uuid(90), dayText) && !r.deleted);
    expect((await record("2026-11-02"))?.data).toMatchObject({ extraId: uuid(90), day: "2026-11-02" });
    // The purchase of 25 Oct is still there: the history is kept.
    expect((await record("2026-10-25"))?.data).toMatchObject({ day: "2026-10-25" });
    // The extra itself is still there (not deleted).
    expect((await test.runtime.data.store.list("shopping_extras")).filter((r) => !r.deleted)).toHaveLength(3);

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Comprato: Detersivo" })).toBeTruthy());
    expect(await record("2026-11-02")).toBeUndefined();
    expect((await record("2026-10-25"))?.data).toMatchObject({ day: "2026-10-25" });

    // Never bought: ticking writes the record, undo removes it.
    await userEvent.click(screen.getByRole("button", { name: "Comprato: Sacchetti" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Comprato: Sacchetti" })).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Comprato: Sacchetti" })).toBeTruthy());
    expect((await test.runtime.data.store.list("extra_purchases")).find((r) => r.id === extraPurchaseIdFor(uuid(92), "2026-11-02") && !r.deleted)).toBeUndefined();
  });

  it("something forgotten is added without leaving the shop: the sheet opens on what is not food and closes on the same list", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping/store", test);
    expect((await screen.findByRole("link", { name: "Lista della spesa" })).getAttribute("href")).toBe("/shopping");
    await userEvent.click(screen.getByRole("link", { name: "Aggiungi" }));
    const form = within(await screen.findByRole("dialog"));
    await userEvent.type(form.getByLabelText("Nome"), "Spugne");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi prodotto" }));
    expect(await screen.findByRole("button", { name: "Spugne" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", { level: 1, name: "Al supermercato" })).toBeTruthy();
  });

  it("a repeat interval can be given when the extra is added", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/shopping", test);
    await userEvent.click(await screen.findByRole("link", { name: "Aggiungi alla lista" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Prodotto non alimentare" }));
    const form = within(screen.getByRole("dialog"));
    await userEvent.type(form.getByLabelText(/Nome/), "Spugne");
    await userEvent.type(form.getByLabelText(/Ripeti ogni/), "0");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi prodotto" }));
    expect(await form.findByText("Scrivi un numero intero di giorni, da 1 in su.")).toBeTruthy();
    await userEvent.clear(form.getByLabelText(/Ripeti ogni/));
    await userEvent.type(form.getByLabelText(/Ripeti ogni/), "14");
    await userEvent.click(form.getByRole("button", { name: "Aggiungi prodotto" }));
    const row = await waitFor(() => screen.getByText("Spugne").closest("li") as HTMLElement);
    expect(row.textContent).toMatch(/Ogni 14 giorni/);
  });
});

describe("Replace a product on the list", () => {
  const crackers = must(createFood({ id: uuid(60), name: "Gallette di prova", basis: "g", per100: { kcal: 380, protein: 8, carbs: 80, fat: 3 }, source: "user", pieceSize: qty(10, "g"), aisle: "dairy" }));

  it("says what changes, moves the plan items that are the food and undoes it all with one tap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, "foods", crackers.id, foodToData(crackers));
    await put(test, "stock_movements", uuid(61), { id: uuid(61), foodId: crackers.id, day: "2026-11-01", kind: "correction-add", quantity: { amount: 200, unit: "g" } });
    await open(`/shopping?sheet=replace&food=${ID.eggs}`, test);

    const sheet = within(await screen.findByRole("dialog", { name: "Sostituisci Uova di prova" }));
    // Eggs are in the plan twice (Monday and Tuesday breakfast); the person decides about the plan, in plain words.
    expect(sheet.getByText("Il piano ha questo alimento in 2 pasti dei prossimi giorni.")).toBeTruthy();
    expect(sheet.getByRole("radio", { name: "Cambia anche il piano (2 pasti)" })).toBeTruthy();
    // Only the food with the same basis and a piece size is offered from home (milk is millilitres, pasta has no piece).
    expect(sheet.queryByRole("button", { name: "Latte di prova" })).toBeNull();
    expect(sheet.queryByRole("button", { name: "Pasta di prova" })).toBeNull();

    // Without picking, nothing can be applied; keeping the plan with nothing added by hand changes nothing, so it is refused too.
    expect((sheet.getByRole("button", { name: "Sostituisci con…" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(sheet.getByRole("button", { name: "Gallette di prova" }));
    await userEvent.click(sheet.getByRole("radio", { name: "Lascia il piano com'è" }));
    expect((sheet.getByRole("button", { name: "Sostituisci con Gallette di prova" }) as HTMLButtonElement).disabled).toBe(true);
    expect(sheet.getByText("La lista, che nasce dal piano, continuerà a chiedere Uova di prova.")).toBeTruthy();

    await userEvent.click(sheet.getByRole("radio", { name: "Cambia anche il piano (2 pasti)" }));
    await userEvent.click(sheet.getByRole("button", { name: "Sostituisci con Gallette di prova" }));
    expect(await screen.findByText("Uova di prova sostituito con Gallette di prova.")).toBeTruthy();

    const refs = async () => (await test.runtime.data.store.list("plan_items")).map((r) => [r.id, (r.data as { ref: { foodId?: string } }).ref.foodId] as const);
    expect(await refs()).toEqual(expect.arrayContaining([[ID.monBreakfast, crackers.id], [ID.tueBreakfast, crackers.id]]));
    // Eggs leave the list (nothing in the plan asks for them any more); the quantity stays 2 and 3 pieces.
    await waitFor(() => expect(screen.queryByText("Uova di prova")).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await refs()).toEqual(expect.arrayContaining([[ID.monBreakfast, ID.eggs], [ID.tueBreakfast, ID.eggs]])));
  });

  it("the person orders the aisles once and the list and the supermarket mode both follow it (SNW-843)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const headings = (): string[] => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    await open("/shopping/store", test);
    await waitFor(() => screen.getByText("Pasta di prova"));
    // Usual order: dairy (eggs) before dry goods (pasta, sauce).
    expect(headings().findIndex((h) => /Latticini e uova/.test(h))).toBeLessThan(headings().findIndex((h) => /Scatolame/.test(h)));

    await userEvent.click(screen.getByRole("link", { name: "Ordina le corsie" }));
    const sheet = within(await screen.findByRole("dialog"));
    for (let i = 0; i < 3; i += 1) await userEvent.click(sheet.getByRole("button", { name: "Sposta su: Scatolame e secco" }));
    await userEvent.click(sheet.getByRole("button", { name: "Fatto" }));
    await waitFor(() => expect(headings().findIndex((h) => /Scatolame/.test(h))).toBeLessThan(headings().findIndex((h) => /Latticini e uova/.test(h))));

    // The list reads the same order.
    cleanup();
    await open("/shopping", test);
    await waitFor(() => screen.getByText("Pasta di prova"));
    expect(headings().findIndex((h) => /Scatolame/.test(h))).toBeLessThan(headings().findIndex((h) => /Latticini e uova/.test(h)));
  });
});
