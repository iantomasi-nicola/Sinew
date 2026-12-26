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
