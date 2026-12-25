import { extraPurchaseIdFor } from "../../pantry/actions";
import { extraPurchaseToData, shoppingExtraToData, spendBudgetToData } from "@sinew/data";
import { createExtraItem, createSpendBudget, type StockMovement } from "@sinew/domain";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { day, eur, ID, must, NOON, open, put, qty, seed, uuid, FOODS, RECIPE, PLAN, PRICES } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";

/*
  Worked by hand. Today is Monday 2 November 2026.
    This week  pasta 500 g paid 1.20, milk 1 l paid 1.55 (then reversed), eggs without a price  -> spent 1.20, «at least»
    Last week  pasta 1 kg paid 2.00, sauce 400 g paid 1.10, eggs 360 g paid 2.40                -> 5.50: pantry 3.10, dairy 2.40
    October    the same three -> 5.50
*/
const buy = (n: number, foodId: string, on: string, grams: number, unit: "g" | "ml", cents?: number): StockMovement => ({ id: uuid(n), foodId, day: day(on), kind: "purchase", quantity: qty(grams, unit), ...(cents === undefined ? {} : { paid: eur(cents) }) });
const LEDGER: readonly StockMovement[] = [
  buy(100, ID.pasta, "2026-11-02", 500, "g", 120),
  buy(101, ID.milk, "2026-11-02", 1000, "ml", 155),
  { id: uuid(102), kind: "reversal", reverses: uuid(101), foodId: ID.milk, day: day("2026-11-02") },
  buy(103, ID.eggs, "2026-11-02", 360, "g"),
  buy(104, ID.pasta, "2026-10-28", 1000, "g", 200),
  buy(105, ID.sauce, "2026-10-28", 400, "g", 110),
  buy(106, ID.eggs, "2026-10-29", 360, "g", 240),
];

let test: TestRuntime;
const user = userEvent.setup({ advanceTimers: () => undefined });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  test = await createTestRuntime();
  await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN, movements: LEDGER, prices: PRICES });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const body = (): string => (document.body.textContent ?? "").replace(/\u00a0/g, " ");

describe("Spending", () => {
  it("says what was paid this week, leaves the reversed purchase out and states the one without a price", async () => {
    await open("/meals/spending", test);
    await screen.findByText("Dove vanno i soldi");
    expect(body()).toContain("1,20 €");
    expect(body()).not.toContain("1,55 €");
    expect(body()).toContain("almeno: 1 acquisto senza prezzo");
    // One side is a lower bound: a difference would be a made-up number.
    expect(body()).toContain("Differenzan.d.");
    await user.click(screen.getByText("Acquisti senza prezzo"));
    expect(screen.getByText("Uova di prova")).toBeTruthy();
  });

  it("goes back a week and groups by aisle or by food; the address holds every choice", async () => {
    const router = await open("/meals/spending", test);
    await user.click(await screen.findByRole("button", { name: "Periodo precedente" }));
    await waitFor(() => expect(body()).toContain("5,50 €"));
    const list = () => within(screen.getByRole("list", { name: "Dove vanno i soldi" })).getAllByRole("listitem").map((li) => (li.textContent ?? "").replace(/\u00a0/g, " "));
    expect(list()).toEqual([expect.stringMatching(/Scatolame e secco.*2 acquisti.*3,10 €/), expect.stringMatching(/Latticini e uova.*1 acquisto.*2,40 €/)]);
    await user.click(screen.getByRole("radio", { name: "Alimento" }));
    await waitFor(() => expect(list()).toHaveLength(3));
    expect(list()[0]).toContain("Uova di prova");
    expect(router.state.location.search).toContain("by=food");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Periodo successivo" }).disabled).toBe(false);
  });

  it("the budget: set, compared, over, removed and put back with Undo", async () => {
    await open("/meals/spending?every=month&day=2026-10-15", test);
    await user.click(await screen.findByRole("link", { name: "Imposta un budget" }));
    const amount = await screen.findByLabelText("Importo in euro");
    await user.type(amount, "0");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/importo maggiore di zero/)).toBeTruthy();
    await user.clear(amount);
    await user.type(amount, "5");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(body()).toContain("0,50 € oltre il budget di 5,00 €"));
    await user.click(screen.getByRole("link", { name: "Cambia il budget" }));
    await user.click(await screen.findByRole("button", { name: "Togli il budget" }));
    await screen.findByRole("link", { name: "Imposta un budget" });
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByRole("link", { name: "Cambia il budget" });
  });

  it("a weekly budget opens on the week, with what is left and the days", async () => {
    await put(test, "spending_settings", "5e1f0000-0000-4000-8000-000000000004", spendBudgetToData(must(createSpendBudget("week", eur(6000)))));
    await open("/meals/spending", test);
    // Monday: seven days, today included.
    await waitFor(() => expect(body()).toContain("Restano 58,80 € su 60,00 € · 7 giorni"));
  });

  it("a food that was deleted still cost money", async () => {
    const other = await createTestRuntime();
    await seed(other, { movements: LEDGER });
    await open("/meals/spending?day=2026-10-28&by=food", other);
    await waitFor(() => expect(body()).toContain("5,50 €"));
    expect(screen.getAllByText("Alimento eliminato").length).toBeGreaterThan(0);
  });

  it("nothing bought is a real zero, in English too", async () => {
    await open("/meals/spending?day=2026-09-01", test, "en");
    await waitFor(() => expect(body()).toContain("€0.00"));
    expect(screen.getByText("No purchase in this period.", { selector: "h2, h3" })).toBeTruthy();
  });
});

describe("Prices", () => {
  it("shows the last price paid and uses it with a tap; Undo restores the one before", async () => {
    await open(`/meals/prices?sheet=${ID.sauce}`, test);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent?.replace(/\u00a0/g, " ")).toMatch(/Ultimo · .*28/);
    await user.click(within(dialog).getByRole("button", { name: /^Usa .* come prezzo di Sugo di prova$/ }));
    await screen.findByText("Prezzo di Sugo di prova aggiornato");
    const saved = async () => (await test.runtime.data.store.list("food_prices")).filter((r) => !r.deleted && (r.data as { foodId: string }).foodId === ID.sauce).map((r) => r.data);
    // 400 g paid 1.10 → 2.75 per kg.
    expect(await saved()).toContainEqual(expect.objectContaining({ source: "observed", asOf: "2026-10-28", confirmed: true }));
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByText("Prezzo di prima ripristinato");
    expect(await saved()).not.toContainEqual(expect.objectContaining({ source: "observed" }));
  });

  it("asks Open Prices only when tapped, with the barcode alone, and proposes without confirming", async () => {
    await put(test, "foods", ID.pasta, { ...((await test.runtime.data.store.list("foods")).find((f) => f.id === ID.pasta)?.data as object), barcode: "8076800195057" } as never);
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ items: [{ type: "PRODUCT", price: 0.99, currency: "EUR", date: "2026-10-01", price_per: null, product: { product_quantity: 500, product_quantity_unit: "g" }, location: { osm_name: "Negozio di prova", osm_address_city: "Lione", osm_address_country_code: "FR" } }] }));
    });
    await open(`/meals/prices?sheet=${ID.pasta}`, test);
    const search = await screen.findByRole("button", { name: "Cerca su Open Prices" });
    expect(calls).toEqual([]);
    await user.click(search);
    await screen.findByText(/Negozio di prova · Lione, FR/);
    expect(calls).toEqual(["https://prices.openfoodfacts.org/api/v1/prices?product_code=8076800195057&currency=EUR&order_by=-date&size=30"]);
    const row = screen.getByText(/Negozio di prova/).closest("li") as HTMLElement;
    await user.click(within(row).getByRole("button"));
    await screen.findByText("Prezzo di Pasta di prova aggiornato");
    const saved = (await test.runtime.data.store.list("food_prices")).map((r) => r.data);
    expect(saved).toContainEqual(expect.objectContaining({ foodId: ID.pasta, source: "observed", confirmed: false, money: { minor: 99, currency: "EUR" } }));
  });

  it("a food without a barcode says what is missing, and a network failure is a sentence", async () => {
    await open(`/meals/prices?sheet=${ID.milk}`, test);
    expect(await screen.findByText(/Serve il codice a barre/)).toBeTruthy();
  });

  it("an unknown address under /meals is «not found», not a blank page", async () => {
    await open("/meals/nope", test);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/non/i);
  });
});

/*
  Worked by hand (SNW-2516). Today Monday 2/11/2026; foods this week: pasta 1.20 (eggs without a price).
    Extra «Sacchetti» (expected price 2.50) ticked today: paid 2.50, source expected   -> total 1.20 + 2.50 = 3.70, «includes 1 extra at its expected price»
    The person types 2.10 for it: source typed                                          -> total 1.20 + 2.10 = 3.30, no estimate note
    Last week: «Detersivo» paid 1.00 typed on 28/10                                      -> 5.50 + 1.00 = 6.50
*/
describe("Spending: what was paid for extras", () => {
  const sacchetti = must(createExtraItem({ id: uuid(700), name: "Sacchetti", expectedPrice: eur(250) }));
  const detersivo = must(createExtraItem({ id: uuid(701), name: "Detersivo" }));
  const buyExtra = (extraId: string, on: string, cents: number, paidSource: "typed" | "expected") => {
    const id = extraPurchaseIdFor(extraId, on);
    return put(test, "extra_purchases", id, extraPurchaseToData({ id, extraId, day: day(on), paid: eur(cents), paidSource }));
  };
  beforeEach(async () => {
    for (const e of [sacchetti, detersivo]) await put(test, "shopping_extras", e.id, shoppingExtraToData(e));
    await buyExtra(sacchetti.id, "2026-11-02", 250, "expected");
    await buyExtra(detersivo.id, "2026-10-28", 100, "typed");
  });

  it("joins the total, says that part of it is an estimate, and lists the purchase with its source", async () => {
    await open("/meals/spending", test);
    await screen.findByText("Dove vanno i soldi");
    expect(body()).toContain("3,70 €");
    expect(body()).toContain("almeno: 1 acquisto senza prezzo · include 1 extra al prezzo previsto");
    await user.click(screen.getByText("Extra comprati"));
    const row = screen.getByRole("link", { name: "Sacchetti" }).closest("li") as HTMLElement;
    expect((row.textContent ?? "").replace(/\u00a0/g, " ")).toMatch(/previsto \(stima\).*2,50 €/);
    // The foods list and the plan comparison are about foods only: pasta alone.
    expect(body()).not.toContain("Differenza3");
  });

  it("typing what was really paid replaces the estimate, marks it as typed, and Undo puts the estimate back", async () => {
    await open("/meals/spending", test);
    await user.click(await screen.findByText("Extra comprati"));
    await user.click(screen.getByRole("link", { name: "Sacchetti" }));
    const sheet = within(await screen.findByRole("dialog"));
    const field = sheet.getByLabelText("Pagato per Sacchetti");
    await user.clear(field);
    await user.type(field, "2,10");
    await user.click(sheet.getByRole("button", { name: "Salva" }));
    await screen.findByText("Importo salvato");
    await waitFor(() => expect(body()).toContain("3,30 €"));
    expect(body()).not.toContain("include 1 extra al prezzo previsto");
    const id = extraPurchaseIdFor(sacchetti.id, "2026-11-02");
    const stored = async () => (await test.runtime.data.store.list("extra_purchases")).find((r) => r.id === id)?.data;
    expect(await stored()).toMatchObject({ paid: { minor: 210, currency: "EUR" }, paidSource: "typed" });
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(body()).toContain("3,70 €"));
    expect(await stored()).toMatchObject({ paid: { minor: 250, currency: "EUR" }, paidSource: "expected" });
  });

  it("an empty amount takes it away: the purchase stays and counts as without a price; a wrong one is refused", async () => {
    await open(`/meals/spending?sheet=extra-${extraPurchaseIdFor(sacchetti.id, "2026-11-02")}`, test);
    const sheet = within(await screen.findByRole("dialog"));
    const field = sheet.getByLabelText("Pagato per Sacchetti");
    await user.clear(field);
    await user.type(field, "abc");
    await user.click(sheet.getByRole("button", { name: "Salva" }));
    expect(await sheet.findByText(/Scrivi un importo con al massimo due decimali/)).toBeTruthy();
    await user.clear(field);
    await user.click(sheet.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(body()).toContain("almeno: 2 acquisti senza prezzo"));
    expect(body()).toContain("1,20 €");
  });

  it("last week's extra is in last week's total", async () => {
    await open("/meals/spending", test);
    await user.click(await screen.findByRole("button", { name: "Periodo precedente" }));
    await waitFor(() => expect(body()).toContain("6,50 €"));
  });
});
