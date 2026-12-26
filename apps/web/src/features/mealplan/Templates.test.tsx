import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mealLogToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, weekTemplateToData } from "@sinew/data";
import { createMealLogEntry, createWeekTemplate } from "@sinew/domain";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { ID, MON, NOON, day, must, open, put, qty, seed, uuid } from "../../test-support/kitchen";

/*
  The synthetic week of the tests (Monday 2 Nov 2026 is «today»). Every food has 100 kcal, 5 P, 10 C, 3 F per 100 g (or ml).
  The plan has 5 entries: Mon breakfast, Mon lunch, Tue breakfast, Tue snack, Wed lunch.
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const TEMPLATE_ID = uuid(900);
/** Two entries: Monday breakfast (milk 200 ml) and Tuesday lunch (pasta 80 g). */
async function withTemplate(test: TestRuntime): Promise<void> {
  const template = must(
    createWeekTemplate({
      id: TEMPLATE_ID,
      name: "Settimana tipo",
      entries: [
        { offset: 0, slot: "breakfast", ref: { kind: "food", foodId: ID.milk, quantity: qty(200, "ml") } },
        { offset: 1, slot: "lunch", ref: { kind: "food", foodId: ID.pasta, quantity: qty(80, "g") } },
      ],
    }),
  );
  await put(test, "week_templates", TEMPLATE_ID, weekTemplateToData(template));
}

const planRows = async (test: TestRuntime) => (await test.runtime.data.store.list("plan_items")).map((r) => r.data as { day: string; slot: string; ref: { foodId?: string } });
const undoButton = (name: RegExp): HTMLElement => screen.getAllByRole("button", { name }).find((b) => !b.hasAttribute("disabled")) as HTMLElement;

describe("Week templates", () => {
  it("saves the week on screen as a template with a name: meals and quantities, no ids, dates or locks", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week&sheet=templates", test);

    const save = await screen.findByRole("button", { name: "Salva come modello" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await userEvent.type(screen.getByRole("textbox", { name: "Nome del modello" }), "Carico");
    await userEvent.click(screen.getByRole("button", { name: "Salva come «Carico»" }));

    await waitFor(async () => expect(await test.runtime.data.store.list("week_templates")).toHaveLength(1));
    const data = (await test.runtime.data.store.list("week_templates"))[0]?.data as { name: string; entries: { offset: number; slot: string }[] };
    expect(data.name).toBe("Carico");
    // Five entries on Monday (0), Monday, Tuesday (1), Tuesday, Wednesday (2).
    expect(data.entries.map((e) => `${e.offset}/${e.slot}`).sort()).toEqual(["0/breakfast", "0/lunch", "1/breakfast", "1/snack", "2/lunch"]);
    expect(JSON.stringify(data)).not.toMatch(/2026-11|locked/);
    // It appears in the list, and the name field is emptied.
    expect(await screen.findByRole("link", { name: "Carico" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Nome del modello" }) as HTMLInputElement).value).toBe("");
  });

  it("does not save an empty week and says why", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week&date=2026-11-16&sheet=templates", test);
    await screen.findByRole("textbox", { name: "Nome del modello" });
    expect(screen.getByRole("button", { name: "Salva come modello" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/è vuota: non c'è niente da salvare/)).toBeTruthy();
    expect(await test.runtime.data.store.list("week_templates")).toHaveLength(0);
  });

  it("applies a template to an empty week in one step, and one undo takes all of it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withTemplate(test);
    await open(`/meals?view=week&date=2026-11-09&sheet=template&template=${TEMPLATE_ID}`, test);

    // The empty target week defaults to «Sostituisci»; the preview lists the two days that change.
    const preview = await screen.findByRole("list", { name: "Cosa cambia" });
    expect(within(preview).getAllByRole("listitem")).toHaveLength(2);
    expect(preview.textContent).toMatch(/aggiunge 1 · toglie 0/);
    await userEvent.click(screen.getByRole("button", { name: "Sostituisci la settimana del 9 nov" }));

    await waitFor(async () => expect(await planRows(test)).toHaveLength(7));
    const rows = await planRows(test);
    expect(rows.filter((r) => r.day >= "2026-11-09").map((r) => `${r.day}/${r.slot}`).sort()).toEqual(["2026-11-09/breakfast", "2026-11-10/lunch"]);
    // Back on the planner, on the week that was filled, with the sheet closed.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(undoButton(/^Annulla: applica «Settimana tipo»/));
    await waitFor(async () => expect(await planRows(test)).toHaveLength(5));
  });

  it("«Sostituisci» keeps a meal already eaten, skips its meal, and says so; «Unisci» removes nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withTemplate(test);
    // Monday breakfast was eaten.
    await put(test, "meal_log", uuid(901), mealLogToData(must(createMealLogEntry({ id: uuid(901), day: MON, slot: "breakfast", ref: { kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") }, plannedItemId: ID.monBreakfast }))));
    await open(`/meals?view=week&sheet=template&template=${TEMPLATE_ID}`, test);

    // The current week has meals: the safe «Unisci» is the default and removes nothing.
    await screen.findByRole("list", { name: "Cosa cambia" });
    expect((screen.getByRole("radio", { name: "Unisci" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Unisci alla settimana del 2 nov" })).toBeTruthy();

    await userEvent.click(screen.getByRole("radio", { name: "Sostituisci" }));
    // The eaten Monday breakfast holds its meal: one template entry does not fit.
    expect(await screen.findByText(/Voci del modello che non entrano.*: 1\./)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sostituisci la settimana del 2 nov" }));

    // Kept: the eaten Monday breakfast. Removed: the 4 others. Added: Tuesday lunch only.
    await waitFor(async () => expect(await planRows(test)).toHaveLength(2));
    const rows = await planRows(test);
    expect(rows.map((r) => `${r.day}/${r.slot}/${r.ref.foodId === ID.eggs ? "eggs" : "pasta"}`).sort()).toEqual(["2026-11-02/breakfast/eggs", "2026-11-03/lunch/pasta"]);

    // One undo brings the whole week back (the eaten entry was never touched).
    await userEvent.click(undoButton(/^Annulla: applica «Settimana tipo»/));
    await waitFor(async () => expect(await planRows(test)).toHaveLength(5));
    expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1);
  });

  it("merging adds the template's entries to what is there", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withTemplate(test);
    await open(`/meals?view=week&sheet=template&template=${TEMPLATE_ID}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Unisci alla settimana del 2 nov" }));
    await waitFor(async () => expect(await planRows(test)).toHaveLength(7));
  });

  it("renames a template, and deletes it in two steps with an undo that puts it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withTemplate(test);
    await open(`/meals?view=week&sheet=template&template=${TEMPLATE_ID}`, test);

    const name = await screen.findByRole("textbox", { name: "Nome" });
    await userEvent.clear(name);
    await userEvent.type(name, "Scarico");
    await userEvent.click(screen.getByRole("button", { name: "Rinomina" }));
    await waitFor(async () => expect(((await test.runtime.data.store.list("week_templates"))[0]?.data as { name: string }).name).toBe("Scarico"));

    await userEvent.click(screen.getByRole("button", { name: "Elimina il modello" }));
    // The question replaces the button; the first answer offered is the safe one.
    const group = await screen.findByRole("group", { name: "Eliminare «Scarico»?" });
    await userEvent.click(within(group).getByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("week_templates")).toHaveLength(0));
    await userEvent.click(undoButton(/^Annulla$/));
    await waitFor(async () => expect(await test.runtime.data.store.list("week_templates")).toHaveLength(1));
    expect(((await test.runtime.data.store.list("week_templates"))[0]?.data as { name: string }).name).toBe("Scarico");
  });

  it("updates a template with the week on screen (same id and name) with an undo, and duplicates it under a new name", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withTemplate(test);
    await open(`/meals?view=week&sheet=template&template=${TEMPLATE_ID}`, test);
    const entriesOf = async (id: string) => ((await test.runtime.data.store.list("week_templates")).find((r) => r.id === id && !r.deleted)?.data as { name: string; entries: unknown[] } | undefined);

    await userEvent.click(await screen.findByRole("button", { name: "Aggiorna con la settimana corrente" }));
    await waitFor(async () => expect((await entriesOf(TEMPLATE_ID))?.entries).toHaveLength(5));
    expect((await entriesOf(TEMPLATE_ID))?.name).toBe("Settimana tipo");
    await userEvent.click(undoButton(/^Annulla$/));
    await waitFor(async () => expect((await entriesOf(TEMPLATE_ID))?.entries).toHaveLength(2));

    // The sheet left with the update (so the «Annulla» is within reach); the copy is made from the sheet again.
    cleanup();
    await open(`/meals?view=week&sheet=template&template=${TEMPLATE_ID}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Duplica" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("week_templates")).filter((r) => !r.deleted)).toHaveLength(2));
    const names = (await test.runtime.data.store.list("week_templates")).map((r) => (r.data as { name: string }).name).sort();
    expect(names).toEqual(["Settimana tipo", "Settimana tipo (copia)"]);
  });

  it("a template that does not exist says so and leads back to the list", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=week&sheet=template&template=${uuid(999)}`, test);
    expect(await screen.findByText(/non esiste più/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tutti i modelli" }).getAttribute("href")).toContain("sheet=templates");
  });
});

describe("Gap from the limits", () => {
  async function withLimits(test: TestRuntime): Promise<void> {
    await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 400 }, protein: { min: 30 } });
  }
  const eat = (n: number, on: typeof MON, grams: number) =>
    mealLogToData(must(createMealLogEntry({ id: uuid(n), day: on, slot: "lunch", ref: { kind: "food", foodId: ID.pasta, quantity: qty(grams, "g") } })));

  it("on the day itself, what was eaten is over the maximum by a signed number and a word; a minimum not reached yet is still to reach", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    // 500 g = 500 kcal and 25 P eaten today: 500 > 400 * 1.05 = 420, so +100 kcal over; protein 25 < 30 but the day is not over.
    await put(test, "meal_log", uuid(910), eat(910, MON, 500));
    await open("/meals?view=day&detail=1", test);
    const gaps = await screen.findByRole("list", { name: "Scarto del mangiato" });
    expect(within(gaps).getByText("+100 kcal").closest("li")?.textContent).toMatch(/sopra/);
    expect(within(gaps).getByText("−5 g").closest("li")?.textContent).toMatch(/da raggiungere/);
    expect(screen.getAllByText("Sopra i limiti").length).toBeGreaterThan(0);
    // The plan keeps its own gap, named apart.
    expect(screen.getByRole("list", { name: "Scarto" })).toBeTruthy();
  });

  it("a day eaten exactly as planned says its gap once, as «Previsto e mangiato», not twice", async () => {
    const test = await createTestRuntime();
    await seed(test);
    // Only a maximum: a minimum on today would read «under» for the plan and «still to reach» for what was eaten, which are different facts.
    await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 400 } });
    // The whole of Monday's plan eaten: 480 kcal, the same as planned.
    await put(test, "meal_log", uuid(920), mealLogToData(must(createMealLogEntry({ id: uuid(920), day: MON, slot: "breakfast", ref: { kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") }, plannedItemId: ID.monBreakfast }))));
    await put(test, "meal_log", uuid(921), mealLogToData(must(createMealLogEntry({ id: uuid(921), day: MON, slot: "lunch", ref: { kind: "recipe", recipeId: ID.recipe, servings: 2 }, plannedItemId: ID.monLunch }))));
    await open("/meals?view=day&detail=1", test);
    const gaps = await screen.findByRole("list", { name: "Scarto del mangiato e del previsto" });
    expect(within(gaps).getAllByText("+80 kcal")).toHaveLength(1);
    expect(screen.queryByRole("list", { name: "Scarto" })).toBeNull();
    expect(screen.getByText("Previsto e mangiato")).toBeTruthy();
  });

  it("a day eaten as planned, with a minimum still to reach, has one verdict and one «sotto»/«da raggiungere», not two blocks that say the same", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await put(test, "meal_log", uuid(922), mealLogToData(must(createMealLogEntry({ id: uuid(922), day: MON, slot: "breakfast", ref: { kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") }, plannedItemId: ID.monBreakfast }))));
    await put(test, "meal_log", uuid(923), mealLogToData(must(createMealLogEntry({ id: uuid(923), day: MON, slot: "lunch", ref: { kind: "recipe", recipeId: ID.recipe, servings: 2 }, plannedItemId: ID.monLunch }))));
    await open("/meals?view=day&detail=1", test);
    await screen.findByRole("list", { name: "Scarto del mangiato e del previsto" });
    expect(screen.getAllByText("Sopra i limiti")).toHaveLength(1);
    expect(screen.getAllByText("+80 kcal")).toHaveLength(1);
    expect(screen.getAllByText("−6 g")).toHaveLength(1);
    expect(screen.getByText("Previsto e mangiato")).toBeTruthy();
    expect(screen.getAllByRole("list", { name: /^Scarto/ })).toHaveLength(1);
  });

  it("on a past day the minimum not reached is simply under, and a nutrient with no data is «dato mancante», never ok", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await put(test, "meal_log", uuid(911), eat(911, day("2026-11-01"), 500));
    await put(test, "meal_log", uuid(912), mealLogToData(must(createMealLogEntry({ id: uuid(912), day: day("2026-10-31"), slot: "snack", free: { kcal: 640, protein: null, carbs: null, fat: null, source: "estimated" } }))));
    await open("/meals?view=day&detail=1&date=2026-11-01", test);
    const past = await screen.findByRole("list", { name: "Scarto del mangiato" });
    expect(within(past).getByText("−5 g").closest("li")?.textContent).toMatch(/sotto/);
    cleanup();
    await open("/meals?view=day&detail=1&date=2026-10-31", test);
    const unknown = await screen.findByRole("list", { name: "Scarto del mangiato" });
    // 640 kcal eaten is over; protein was not given: unknown, not zero and not ok.
    expect(within(unknown).getByText("+240 kcal")).toBeTruthy();
    expect(unknown.textContent).toMatch(/Proteine.*dato mancante/);
  });

  it("the day card of the week says the verdict in words with a mark, and lists only what needs attention", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await open("/meals?view=week", test);
    const monday = (await screen.findByRole("article", { name: /^lun/ }));
    // Monday plans 480 kcal against a maximum of 400 (+80) and 24 g protein against 30 (-6).
    expect(within(monday).getByText("Sopra i limiti")).toBeTruthy();
    expect(within(monday).getByText("+80 kcal").closest("li")?.textContent).toMatch(/sopra/);
    expect(within(monday).getByText("−6 g")).toBeTruthy();
  });
});

describe("Keyboard shortcuts", () => {
  const press = (target: Element | Window, code: string, extra: { altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean } = {}): void => {
    fireEvent.keyDown(target, { code, altKey: true, shiftKey: true, ...extra });
  };

  it("Alt+Shift keys move through the planner by URL; a bare key, Ctrl or a field do nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const router = await open("/meals?view=day", test);
    await screen.findByRole("heading", { name: "Colazione" });

    press(window, "ArrowRight");
    await waitFor(() => expect(router.state.location.search).toContain("date=2026-11-03"));
    press(window, "KeyO");
    await waitFor(() => expect(router.state.location.search).not.toContain("date="));
    press(window, "KeyV");
    await waitFor(() => expect(router.state.location.search).toContain("view=week"));
    press(window, "KeyD");
    await waitFor(() => expect(router.state.location.search).toContain("sheet=templates"));
  });

  it("does nothing without Alt+Shift, with Ctrl, while typing, or while a sheet is open", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const router = await open("/meals?view=day&sheet=templates", test);
    const field = await screen.findByRole("textbox", { name: "Nome del modello" });
    press(field, "KeyK");
    press(window, "KeyK");
    press(window, "KeyO", { altKey: false });
    press(window, "KeyO", { ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(router.state.location.search).toBe("?view=day&sheet=templates");
  });

  it("the Shortcuts sheet is a route and lists every key with its caps", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=keys", test);
    const list = await screen.findByRole("list", { name: "Scorciatoie da tastiera" });
    const today = within(list).getByText("Vai a oggi").closest("li") as HTMLElement;
    expect(Array.from(today.querySelectorAll("kbd")).map((k) => k.textContent)).toEqual(["Alt", "Maiusc", "O"]);
    expect(within(list).getAllByRole("listitem").length).toBeGreaterThanOrEqual(10);
  });
});
