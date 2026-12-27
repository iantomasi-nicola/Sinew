import { addDays } from "@sinew/domain";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { todayIso } from "../checkin/format";
import { openRoute, seedFood, seedMeal, seedWeighIn } from "../checkin/test-render";
import { mondayOf } from "../mealplan/mealplan";
import { put, uuid } from "../../test-support/kitchen";

const today = (): ReturnType<typeof todayIso> => todayIso(Date.now());
const card = async (title: string): Promise<HTMLElement> => (await screen.findByRole("heading", { name: title })).closest("section") as HTMLElement;

function facts(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dt of el.querySelectorAll("dt")) out[dt.textContent ?? ""] = (dt.nextElementSibling?.textContent ?? "").trim();
  return out;
}

describe("Report", () => {
  it("invites to record instead of showing empty cards when the week has nothing", async () => {
    await openRoute("/report", await createTestRuntime());
    expect(await screen.findByText("Questa settimana è ancora vuota")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Nutrizione" })).toBeNull();
  });

  it("shows what was eaten and the weight with their basis, and says «missing» (not zero) for spending", async () => {
    const test = await createTestRuntime();
    const rice = await seedFood(test, { kcal: 400, protein: 10 });
    // 150 g of rice = 600 kcal and 15 g protein (by hand: 150 / 100 x 400 and x 10).
    await seedMeal(test, today(), rice, 150);
    await seedWeighIn(test, today(), 72);
    await openRoute("/report", test);
    const nutrition = await card("Nutrizione");
    expect(within(nutrition).getAllByText("600")[0]).toBeTruthy();
    expect(within(nutrition).getByText(/Nessun limite impostato · noto il 100 %/)).toBeTruthy();
    expect(facts(nutrition)["Proteine"]).toBe("15 g/giorno");
    expect(facts(nutrition)["Voci fuori piano"]).toBe("1 su 1");
    const body = await card("Corpo");
    expect(within(body).getByText("72")).toBeTruthy();
    expect(within(body).getByText(/calcolato/)).toBeTruthy();
    // No purchase: no empty card, a row of the «Ancora vuoto» list that says so and links to the Shopping list.
    const spending = (await within(await screen.findByRole("list", { name: "Ancora vuoto" })).findByRole("link", { name: "Spesa" })).closest("li") as HTMLElement;
    expect(within(spending).getByText("Nessun acquisto registrato")).toBeTruthy();
    expect(within(spending).queryByText(/\d/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Spesa" })).toBeNull();
    const habits = await card("Abitudini");
    expect(within(habits).getAllByRole("img").map((row) => row.getAttribute("aria-label"))[1]).toMatch(/^Pasti registrati: .* fatto/);
    // The day marks are drawn shapes, not font characters (SNW-1030).
    const text = Array.from(habits.querySelectorAll("[data-state]")).map((m) => m.textContent ?? "").join("");
    expect(text).toBe("");
    expect(habits.querySelectorAll("[data-state] svg").length).toBe(21);
  });

  it("shows the glucose of the week in the unit chosen, converted only for reading (SNW-4006)", async () => {
    const test = await createTestRuntime();
    await put(test, "health_measurements", uuid(1), { id: uuid(1), day: today(), kind: "glucose", value: 91, unit: "mg/dL", moment: "fasting" });
    await openRoute("/report", test);
    const health = await card("Salute misurata");
    expect(facts(health)["Glicemia, ultima"]).toContain("91 mg/dL");
    await userEvent.click(within(health).getByRole("radio", { name: "mmol/L" }));
    expect(facts(health)["Glicemia, ultima"]).toContain("5,05 mmol/L");
  });

  it("moves between weeks through the URL and goes back to this week", async () => {
    const test = await createTestRuntime();
    const rice = await seedFood(test, { kcal: 400 });
    await seedMeal(test, addDays(mondayOf(today()), -3), rice, 100);
    await openRoute("/report", test);
    await screen.findByText("Questa settimana è ancora vuota");
    await userEvent.click(screen.getByRole("button", { name: "Settimana precedente" }));
    const nutrition = await card("Nutrizione");
    expect(within(nutrition).getAllByText("400")[0]).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settimana successiva" }).hasAttribute("disabled")).toBe(false);
    await userEvent.click(screen.getByRole("link", { name: "Questa settimana" }));
    expect(await screen.findByText("Questa settimana è ancora vuota")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settimana successiva" }).hasAttribute("disabled")).toBe(true);
  });

  it("opens the share sheet from the URL with the summary as plain text", async () => {
    const test = await createTestRuntime();
    const rice = await seedFood(test, { kcal: 400 });
    await seedMeal(test, today(), rice, 150);
    await openRoute("/report?sheet=share", test);
    const dialog = await screen.findByRole("dialog", { name: "Riepilogo da condividere" });
    const text = within(dialog).getByLabelText("Testo semplice, con quello che hai registrato.").textContent ?? "";
    expect(text).toContain("Energia: 600 kcal/giorno");
    expect(text).not.toContain("Peso:");
    expect(within(dialog).getByRole("button", { name: "Copia" })).toBeTruthy();
  });

  it("reaches the progress photos from a row with a one-line reason, like the other navigation rows", async () => {
    await openRoute("/report", await createTestRuntime());
    const link = await screen.findByRole("link", { name: "Foto dei progressi" });
    expect(link.getAttribute("href")).toBe("/progress/photos");
    expect(link.closest("li")?.textContent).toContain("restano sul tuo dispositivo");
  });

  it("has the same keys in both languages", async () => {
    const { REPORT_MESSAGES } = await import("./messages");
    expect(Object.keys(REPORT_MESSAGES.en).sort()).toEqual(Object.keys(REPORT_MESSAGES.it).sort());
  });
});
