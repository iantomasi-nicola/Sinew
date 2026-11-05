import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeAi, openCapture } from "../capture/test-support";
import { emptyForm } from "../lib/food-form";
import { describedOf, formWithDescription } from "./FillSheet";

/*
  One «Fill in with AI» entry: the sheet holds the description box (already filled with the name and the notes) and the two
  sources, each with its own one-line explanation.
*/

describe("the description box of the AI sheet", () => {
  it("starts as the name and the notes together, and leaves the form untouched when it is not changed", () => {
    const form = { ...emptyForm(), name: "Yogurt greco", description: "intero, 150 g" };
    expect(describedOf(form)).toBe("Yogurt greco — intero, 150 g");
    expect(formWithDescription(form, "Yogurt greco — intero, 150 g")).toBe(form);
    expect(describedOf({ ...emptyForm(), name: "Riso" })).toBe("Riso");
  });

  it("changed, it becomes the notes (without repeating the name), and the name too when there is none", () => {
    const form = { ...emptyForm(), name: "Yogurt greco" };
    expect(formWithDescription(form, "Yogurt greco 0% da 170 g")).toMatchObject({ name: "Yogurt greco", description: "0% da 170 g" });
    expect(formWithDescription(form, "skyr naturale")).toMatchObject({ name: "Yogurt greco", description: "skyr naturale" });
    expect(formWithDescription(emptyForm(), "  yogurt   greco 0% ")).toMatchObject({ name: "yogurt greco 0%", description: "yogurt greco 0%" });
  });
});

describe("the sheet", () => {
  async function openSheet() {
    const ai = fakeAi();
    const opened = await openCapture("/foods/new", await createTestRuntime(), { ai });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Nome", { exact: true }), "Yogurt greco");
    await user.type(screen.getByLabelText("Note", { exact: true }), "intero");
    return { ...opened, user };
  }

  it("is the only AI entry of the editor, and opens with the description filled in and the two sources explained", async () => {
    const { user } = await openSheet();
    expect(screen.queryByRole("button", { name: "Descrivi con AI" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /AI$/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Compila con AI" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Compila con AI" }));
    expect((sheet.getByLabelText("Descrivi l'alimento") as HTMLInputElement).value).toBe("Yogurt greco — intero");
    expect(sheet.getByText(/Prende i valori da una scheda di laboratorio di USDA/)).toBeTruthy();
    expect(sheet.getByText(/Due modelli Gemini stimano i valori e si confrontano/)).toBeTruthy();
    expect(sheet.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" })).toBeTruthy();
    expect(sheet.getByRole("button", { name: "Genera con IA Gemini (stima)" })).toBeTruthy();
  });

  it("sends the edited description to the AI", async () => {
    const { user, ai } = await openSheet();
    ai.script = [JSON.stringify({ kcal: 60, confidence: "medium", reason: "x" })];
    await user.click(screen.getByRole("button", { name: "Compila con AI" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Compila con AI" }));
    const box = sheet.getByLabelText("Descrivi l'alimento");
    await user.clear(box);
    await user.type(box, "Yogurt greco 0% da 170 g");
    await user.click(sheet.getByRole("button", { name: "Genera con IA Gemini (stima)" }));
    await screen.findByText(/Risposta di gemini-test-001 in /);
    expect(ai.requests[0]?.text).toContain("0% da 170 g");
  });
});
