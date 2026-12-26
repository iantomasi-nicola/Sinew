import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recurringMealToData } from "@sinew/data";
import { createRecurringMeal } from "@sinew/domain";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { ID, NOON, must, open, put, qty, seed, uuid } from "../../test-support/kitchen";

/* Monday 2 Nov 2026 is «today»; the seeded plan has Monday breakfast and lunch, Tuesday breakfast and snack, Wednesday lunch. */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const RULE = uuid(950);
async function withRule(test: TestRuntime, patch: { weekdays?: number[]; slot?: string; paused?: boolean } = {}): Promise<void> {
  const rule = must(
    createRecurringMeal({
      id: RULE,
      name: "Cena fissa",
      slot: patch.slot ?? "dinner",
      weekdays: patch.weekdays ?? [0, 2],
      refs: [{ kind: "food", foodId: ID.pasta, quantity: qty(80, "g") }],
      paused: patch.paused === true,
    }),
  );
  await put(test, "recurring_meals", RULE, recurringMealToData(rule));
}
const planCount = async (test: TestRuntime): Promise<number> => (await test.runtime.data.store.list("plan_items")).filter((r) => !r.deleted).length;

describe("Recurring meals", () => {
  it("proposes a recurring meal on a matching day and writes NOTHING until the person confirms", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withRule(test);
    await open("/meals?view=day", test);
    expect(await screen.findByRole("button", { name: "Aggiungi al piano: Cena fissa" })).toBeTruthy();
    const before = await planCount(test);
    // Reload-like stability: the proposal is a projection, no write happened by looking.
    expect(await planCount(test)).toBe(before);

    await userEvent.click(screen.getByRole("button", { name: "Aggiungi al piano: Cena fissa" }));
    await waitFor(async () => expect(await planCount(test)).toBe(before + 1));
    const added = (await test.runtime.data.store.list("plan_items")).map((r) => r.data as { day: string; slot: string; ref: { foodId?: string } }).find((d) => d.slot === "dinner");
    expect(added).toMatchObject({ day: "2026-11-02", slot: "dinner", ref: { foodId: ID.pasta } });
    // Once the meal has something, the proposal is gone.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Aggiungi al piano: Cena fissa" })).toBeNull());
  });

  it("proposes in the week view too, one row per day, and one tap adds them all in one step", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withRule(test); // Monday and Wednesday dinner
    await open("/meals?view=week", test);
    expect(await screen.findByRole("button", { name: "Aggiungi al piano: Cena fissa · lun 2 nov" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aggiungi al piano: Cena fissa · mer 4 nov" })).toBeTruthy();
    const before = await planCount(test);
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi tutti (2)" }));
    await waitFor(async () => expect(await planCount(test)).toBe(before + 2));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Aggiungi al piano: Cena fissa/ })).toBeNull());
  });

  it("proposes nothing on a day that is not one of its days, when paused, or for a meal that already has something", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withRule(test, { weekdays: [1] }); // Tuesday only
    await open("/meals?view=day", test);
    await screen.findByText("Pranzo");
    expect(screen.queryByRole("button", { name: /Aggiungi al piano: Cena fissa/ })).toBeNull();
    cleanup();

    const paused = await createTestRuntime();
    await seed(paused);
    await withRule(paused, { paused: true });
    await open("/meals?view=day", paused);
    await screen.findByText("Pranzo");
    expect(screen.queryByRole("button", { name: /Aggiungi al piano: Cena fissa/ })).toBeNull();
    cleanup();

    const busy = await createTestRuntime();
    await seed(busy);
    await withRule(busy, { slot: "lunch" }); // Monday lunch already has food
    await open("/meals?view=day", busy);
    await screen.findByText("Pranzo");
    expect(screen.queryByRole("button", { name: /Aggiungi al piano: Cena fissa/ })).toBeNull();
  });

  it("«Non oggi» remembers the skipped day on the rule and the proposal goes away", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withRule(test);
    await open("/meals?view=day", test);
    await userEvent.click(await screen.findByRole("button", { name: "Non oggi: Cena fissa" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Aggiungi al piano: Cena fissa/ })).toBeNull());
    const data = (await test.runtime.data.store.list("recurring_meals"))[0]?.data as { skipped: string[] };
    expect(data.skipped).toEqual(["2026-11-02"]);
    expect(await test.runtime.data.store.list("plan_items").then((r) => r.some((x) => (x.data as { slot?: string } | null)?.slot === "dinner"))).toBe(false);
  });

  it("makes a meal recurring from its own menu, on the weekday of the meal", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=recurring&slot=breakfast", test);
    await userEvent.click(await screen.findByRole("button", { name: "Rendi ricorrente" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("recurring_meals")).toHaveLength(1));
    const data = (await test.runtime.data.store.list("recurring_meals"))[0]?.data as { slot: string; weekdays: number[]; refs: unknown[] };
    expect(data).toMatchObject({ slot: "breakfast", weekdays: [0] });
    expect(data.refs.length).toBeGreaterThan(0);
    expect(await screen.findByText("Colazione", { selector: "li *, li" })).toBeTruthy();
  });

  it("lists the rules with an empty-state, and pausing one is saved", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?sheet=recurring", test);
    expect(await screen.findByText("Nessun pasto ricorrente.")).toBeTruthy();
    cleanup();
    const other = await createTestRuntime();
    await seed(other);
    await withRule(other);
    await open("/meals?sheet=recurring", other);
    await userEvent.click(await screen.findByText("Giorni e pausa"));
    await userEvent.click(screen.getByRole("button", { name: "Metti in pausa" }));
    await waitFor(async () => expect(((await other.runtime.data.store.list("recurring_meals"))[0]?.data as { paused: boolean }).paused).toBe(true));
  });
});
