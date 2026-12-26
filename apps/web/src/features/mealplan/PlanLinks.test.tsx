import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID } from "@sinew/data";
import { createTestRuntime } from "../../test-support/runtime";
import { ID, MON, NOON, open, put, seed } from "../../test-support/kitchen";

/* Monday 2 Nov 2026 is «today». Monday of the synthetic week: 480 kcal planned (see MealPlan.test.tsx). */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Meal plan — plan a treat (SNW-643)", () => {
  it("plans free kcal in a meal: one plan record, counted in the day, declared, and pushing the day over its limit", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 1000 } });
    await open("/meals?view=day&detail=1&sheet=add&slot=dinner", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Sgarro a kcal" }));
    await userEvent.click(screen.getByRole("button", { name: "800" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Che cos'era (facoltativo)" }), "pizza");
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    await waitFor(async () => expect(await test.runtime.data.store.list("plan_items")).toHaveLength(6));
    const treat = (await test.runtime.data.store.list("plan_items")).find((r) => (r.data as { ref: { kind: string } }).ref.kind === "free");
    expect(treat?.data).toMatchObject({ day: MON, slot: "dinner", ref: { kind: "free", free: { kcal: 800, source: "estimated", label: "pizza" } } });
    // Unknown macros are absent, never 0.
    expect((treat?.data as { ref: { free: Record<string, unknown> } }).ref.free).not.toHaveProperty("protein");
    const declared = await screen.findByTestId("treat-declared");
    expect(declared.textContent).toMatch(/800\skcal/);
    expect(declared.textContent).toMatch(/non conosci tutte le macro/);
    // 480 + 800 = 1.280 kcal against a limit of 1.000: over, and said with the number.
    expect(document.body.textContent).toMatch(/\+280\skcal/);
    // The sign of the gap is an icon of the set, not a text glyph (SNW-823): the word and the number stay.
    expect(document.querySelector('[data-key="kcal"] svg')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/[▲▼✓]/);
    // A treat reserves nothing from the pantry.
    expect((await test.runtime.data.store.list("stock_movements")).filter((r) => (r.data as { kind: string }).kind === "consumption")).toHaveLength(0);
  });

  it("marks a planned treat as eaten: free energy that points at the plan item, nothing leaves the pantry", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=add&slot=dinner", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Sgarro a kcal" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Kcal" }), "500");
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    const dinner = (await screen.findByRole("heading", { name: "Cena" })).closest("section") as HTMLElement;
    await userEvent.click(await within(dinner).findByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const entry = (await test.runtime.data.store.list("meal_log"))[0];
    const plan = (await test.runtime.data.store.list("plan_items")).find((r) => (r.data as { ref: { kind: string } }).ref.kind === "free");
    expect(entry?.data).toMatchObject({ slot: "dinner", free: { kcal: 500 }, plannedItemId: plan?.id });
    expect((await test.runtime.data.store.list("stock_movements")).filter((r) => (r.data as { kind: string }).kind === "consumption")).toHaveLength(0);
  });

  it("refuses a treat without kcal and writes nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=add&slot=dinner", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Sgarro a kcal" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Kcal" }), "0");
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/kcal/);
    expect(await test.runtime.data.store.list("plan_items")).toHaveLength(5);
  });
});

describe("Meal plan — edit a planned treat (SNW-953)", () => {
  const planTreat = async (test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<string> => {
    await open("/meals?view=day&sheet=add&slot=dinner", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Sgarro a kcal" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Kcal" }), "800");
    await userEvent.type(screen.getByRole("textbox", { name: "Che cos'era (facoltativo)" }), "pizza");
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    await waitFor(async () => expect(await test.runtime.data.store.list("plan_items")).toHaveLength(6));
    const treat = (await test.runtime.data.store.list("plan_items")).find((r) => (r.data as { ref: { kind: string } }).ref.kind === "free");
    return treat?.id ?? "";
  };

  it("says on the day of the week that a treat is planned, with its kcal, and says nothing on the others (SNW-952)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await planTreat(test);
    cleanup();
    await open("/meals?view=week", test);
    const marks = await screen.findAllByTestId("week-treat");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.textContent).toBe("Sgarro 800 kcal");
  });

  it("changes the label, the source and the macros of a planned treat in its sheet, not only the kcal", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const id = await planTreat(test);
    cleanup();
    const router = await open(`/meals?view=day&sheet=item&item=${id}`, test);
    const label = await screen.findByRole("textbox", { name: "Che cos'era (facoltativo)" });
    expect((label as HTMLInputElement).value).toBe("pizza");
    expect((screen.getByRole("textbox", { name: "Kcal" }) as HTMLInputElement).value).toBe("800");
    await userEvent.clear(label);
    await userEvent.type(label, "pizza margherita");
    await userEvent.click(screen.getByRole("radio", { name: "Inserite da me" }));
    await userEvent.click(screen.getByText("Macro, se le conosci"));
    await userEvent.type(screen.getByRole("textbox", { name: /^Proteine/ }), "30");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(router.state.location.search).not.toMatch(/sheet=item/));
    const plan = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === id);
    expect(plan?.data).toMatchObject({ ref: { kind: "free", free: { kcal: 800, label: "pizza margherita", source: "declared", protein: 30 } } });
  });

  it("eats a planned treat with other kcal than planned: the log has what was really eaten, the plan keeps the plan", async () => {
    const test = await createTestRuntime();
    await seed(test);
    const id = await planTreat(test);
    cleanup();
    await open(`/meals?view=day&sheet=eat&item=${id}`, test);
    const kcal = await screen.findByRole("textbox", { name: "Kcal" });
    expect((kcal as HTMLInputElement).value).toBe("800");
    await userEvent.clear(kcal);
    await userEvent.type(kcal, "600");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const entry = (await test.runtime.data.store.list("meal_log"))[0];
    expect(entry?.data).toMatchObject({ slot: "dinner", free: { kcal: 600, label: "pizza" }, plannedItemId: id });
    const plan = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === id);
    expect(plan?.data).toMatchObject({ ref: { kind: "free", free: { kcal: 800 } } });
    await waitFor(() => expect(document.body.textContent).toMatch(/mangiato 600 kcal invece di 800 kcal/));
  });
});

describe("Meal plan — save a meal as a recipe (SNW-860)", () => {
  it("opens a new recipe whose ingredients are the foods of the meal, and writes nothing until it is saved", async () => {
    // The recipe editor is a screen of its own (a lazy chunk with a long tree of modules): vitest transforms it on first use, which on a loaded machine takes longer
    // than any wait on screen. Loaded here, it is part of the test's own time limit and the navigation below finds it ready.
    await import("../foods/FoodsRouter");
    const test = await createTestRuntime();
    await seed(test);
    const router = await open(`/meals?view=day&sheet=item&item=${ID.monLunch}`, test);
    const before = (await test.runtime.data.store.list("recipes")).length;
    await userEvent.click(await screen.findByRole("button", { name: "Salva questo pasto come ricetta" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/recipes/new"));
    // The lunch of Monday is the recipe: its ingredients (160 g + 200 g in the synthetic data) become rows.
    const rows = await screen.findAllByLabelText("Quantità");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("Pranzo");
    expect(await test.runtime.data.store.list("recipes")).toHaveLength(before);
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("recipes")).toHaveLength(before + 1));
  });
});
