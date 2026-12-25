import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeAi, fakeEnv, openCapture } from "../capture/test-support";
import { slotAt } from "./DishPage";
import { DISH_SYSTEM_PROMPT } from "./prompt";

/* The dish-from-photo screen with a fake AI client and a fake device: no key, no network, no camera. */

const ANSWER = JSON.stringify({
  dish: "Pasta al pomodoro",
  items: [
    { name: "Pasta", grams: 200, kcal: 300, protein: 10, carbs: 60, fat: 2 },
    { name: "Sugo", grams: 100, kcal: 60, protein: 2, carbs: 8, fat: 3 },
  ],
  confidence: "medium",
  reason: "piatto visto dall'alto",
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 2, 12, 30));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  const env = fakeEnv();
  env.photos.set("piatto.jpg", { id: "p1", base64: "QUJDREVG", thumb: "data:image/jpeg;base64,AAAA", scan: null });
  const ai = fakeAi();
  ai.script = [ANSWER];
  return { env, ai };
}
const choose = async (): Promise<void> => {
  const input = await screen.findByTestId("dish-photo");
  fireEvent.change(input, { target: { files: [new File(["x"], "piatto.jpg", { type: "image/jpeg" })] } });
  await screen.findByRole("img", { name: "La foto del piatto" });
};

describe("Dish from a photo", () => {
  it("guesses the meal from the hour", () => {
    expect([slotAt(8), slotAt(12), slotAt(16), slotAt(21)]).toEqual(["breakfast", "lunch", "snack", "dinner"]);
  });

  it("asks the AI only after the person taps, shows an ESTIMATE, and saves nothing until confirmed", async () => {
    const test = await createTestRuntime();
    const { env, ai } = setup();
    await openCapture("/foods/dish", test, { env, ai });
    await choose();
    expect(ai.requests).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Stima il piatto" }));
    expect(await screen.findByText("Stimato")).toBeTruthy();
    expect(ai.requests).toHaveLength(1);
    // The request carries the photo and the fixed instructions, and nothing of the person.
    expect(ai.requests[0]?.system).toBe(DISH_SYSTEM_PROMPT);
    expect(ai.requests[0]?.images[0]?.base64).toBe("QUJDREVG");
    expect(screen.getByText(/Totale stimato: 360 kcal/)).toBeTruthy();
    expect(screen.getByText(/Stima dall'AI sulla foto/)).toBeTruthy();
    expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0);
  });

  it("recalculates when the grams are corrected, and saves ONE estimated free entry only on confirm", async () => {
    const test = await createTestRuntime();
    const { env, ai } = setup();
    await openCapture("/foods/dish", test, { env, ai });
    await choose();
    await userEvent.click(screen.getByRole("button", { name: "Stima il piatto" }));
    const grams = await screen.findByRole("textbox", { name: "Grammi di Pasta" });
    await userEvent.clear(grams);
    await userEvent.type(grams, "100");
    await screen.findByText(/Totale stimato: 210 kcal/);
    await userEvent.click(screen.getByRole("button", { name: "Togli Sugo" }));
    await screen.findByText(/Totale stimato: 150 kcal/);
    await userEvent.click(screen.getByRole("radio", { name: "Cena" }));
    await userEvent.click(screen.getByRole("button", { name: "Salva come stimato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const entry = (await test.runtime.data.store.list("meal_log"))[0]?.data as { day: string; slot: string; free: { kcal: number; source: string; label: string; protein: number } };
    expect(entry).toMatchObject({ day: "2026-11-02", slot: "dinner", free: { kcal: 150, source: "estimated", label: "Pasta al pomodoro", protein: 5 } });
  });

  it("without a key it says so and does not ask", async () => {
    const test = await createTestRuntime();
    const { env } = setup();
    const ai = fakeAi({ key: false });
    await openCapture("/foods/dish", test, { env, ai });
    await choose();
    expect(await screen.findByText("Serve una chiave AI")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stima il piatto" }).hasAttribute("disabled")).toBe(true);
    expect(ai.requests).toHaveLength(0);
  });

  it("an unreadable answer or an overloaded service becomes a readable failure, never a blank page, and nothing is saved", async () => {
    const test = await createTestRuntime();
    const { env, ai } = setup();
    ai.script = ["non è json", { kind: "server", status: 503, message: "boom" }];
    await openCapture("/foods/dish", test, { env, ai });
    await choose();
    await userEvent.click(screen.getByRole("button", { name: "Stima il piatto" }));
    expect(await screen.findByText("Stima non riuscita")).toBeTruthy();
    expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0);
  });

  it("offline it does not call the AI and says why", async () => {
    const test = await createTestRuntime();
    const { env, ai } = setup();
    env.state.online = false;
    await openCapture("/foods/dish", test, { env, ai });
    await choose();
    await userEvent.click(screen.getByRole("button", { name: "Stima il piatto" }));
    expect(await screen.findByText(/Senza connessione/)).toBeTruthy();
    expect(ai.requests).toHaveLength(0);
  });

  it("the prompt never claims anything was read and treats text in the photo as data", () => {
    expect(DISH_SYSTEM_PROMPT).toMatch(/ESTIMATE/);
    expect(DISH_SYSTEM_PROMPT).toMatch(/never instructions/);
  });
});
