import { ASSISTANT_COLLECTION } from "@sinew/data";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { fakeAi, openCapture, type FakeAi } from "../foods/capture/test-support";
import { GUIDED_SCREENS, guideOf } from "./guides";

// Synthetic Monday 2 Nov 2026, 12:00: the last complete week is 26 October – 1 November. No network and no real key.
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SECRET_NOTE = "gambe pesanti dopo le ripetute";
const dayBefore = (n: number): string => new Date(Date.UTC(2026, 10, 2 - n)).toISOString().slice(0, 10);

/** This week 70, 71, 72 kg (mean 71), the week before 73, 74, 75 (mean 74), one journal note. */
async function seeded(): Promise<TestRuntime> {
  const test = await createTestRuntime();
  for (const [n, weightKg] of [[1, 70], [3, 71], [5, 72], [8, 73], [9, 74], [10, 75]] as const) await put(test, "weigh_ins", uuid(500 + n), { id: uuid(500 + n), day: dayBefore(n), weightKg, source: "manual" });
  await put(test, "journal_entries", uuid(700), { id: uuid(700), day: dayBefore(2), text: SECRET_NOTE, tags: [] });
  return test;
}

const answer = (paragraphs: string[], proposals: unknown[] = []): string => JSON.stringify({ kind: "answer", paragraphs, proposals });
const start = async (test: TestRuntime, script: FakeAi["script"], path = "/assistant") => {
  const ai = fakeAi();
  ai.script = script;
  return openCapture(path, test, { ai });
};
const chip = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const preview = () => userEvent.click(screen.getByRole("button", { name: "Vedi cosa parte" }));
const agree = async () => userEvent.click(await screen.findByRole("button", { name: "Acconsento e invia" }));
const everything = async (test: TestRuntime) => JSON.stringify(await test.runtime.data.store.allRecords());

describe("Asking", () => {
  it("ticks no data by itself, and nothing can be sent without choosing", async () => {
    const { ai, router } = await start(await seeded(), [answer(["ok"])]);
    await screen.findByRole("button", { name: "Corpo" });
    await preview();
    expect(screen.getByRole("alert").textContent).toBe("Scegli almeno un tipo di dati.");
    expect(router.state.location.hash).toBe("");
    expect(ai.requests).toEqual([]);
  });

  it("sends exactly the text of the preview, once, and only after the consent", async () => {
    const test = await seeded();
    const before = await everything(test);
    const { ai, router } = await start(test, [answer(["Il peso medio è {{N1}}, {{N2}} rispetto a prima."], [{ screen: "checkin", text: "Segna il sonno per avere più dati." }])]);
    await screen.findByRole("button", { name: "Corpo" });
    await chip("Corpo");
    await preview();
    const exact = (await screen.findByTestId("exact-text")).textContent;
    expect(exact).toContain("{{N1}} = 71,0 kg | Peso, media | Giorni registrati 3 su 7");
    expect(exact).toContain("{{N2}} = −3 kg");
    expect(exact).not.toContain(SECRET_NOTE);
    expect(router.state.location.hash).toBe("#review");
    expect(ai.requests).toEqual([]);

    await agree();
    const region = await screen.findByRole("region", { name: "Risposta" });
    expect(region.textContent).toBe("Il peso medio è 71,0 kg, −3 kg rispetto a prima.");
    expect(ai.requests).toHaveLength(1);
    expect(ai.requests[0]?.text).toBe(exact);
    expect(ai.requests[0]?.images).toEqual([]);
    const sources = screen.getByRole("list", { name: "Da dove vengono i numeri" });
    expect(within(sources).getAllByRole("listitem")).toHaveLength(2);
    expect(sources.textContent).toContain("calcolato");
    expect(screen.getByRole("link", { name: "Apri Check-in" }).getAttribute("href")).toBe("/checkin");
    // The archive is as it was, and the exchange never waits to be synced.
    expect(await everything(test)).toBe(before);
    expect(JSON.stringify(await test.runtime.data.store.outbox())).not.toContain(ASSISTANT_COLLECTION);
  });

  it("sends the journal notes only when ticked for this question, and never remembers that", async () => {
    const test = await seeded();
    await start(test, [answer(["ok"])]);
    await screen.findByRole("button", { name: "Benessere" });
    await chip("Benessere");
    const notes = () => screen.getByRole("switch", { name: "Anche le note del Diario" });
    expect(notes().getAttribute("aria-checked")).toBe("false");
    await userEvent.click(notes());
    await preview();
    expect((await screen.findByTestId("exact-text")).textContent).toContain(SECRET_NOTE);
    cleanup();
    await start(test, [answer(["ok"])]);
    // The category is remembered, the notes are not.
    await waitFor(() => expect(screen.getByRole("button", { name: "Benessere" }).getAttribute("aria-pressed")).toBe("true"));
    expect(notes().getAttribute("aria-checked")).toBe("false");
  });

  it("after a failure waits for a new consent, and says which model is next", async () => {
    const { ai } = await start(await seeded(), [{ kind: "server", status: 503, message: "x" }, answer(["Tutto bene."])]);
    await screen.findByRole("button", { name: "Corpo" });
    await chip("Corpo");
    await preview();
    await agree();
    expect((await screen.findByRole("alert")).textContent).toContain("Il servizio AI ha un problema");
    expect(ai.requests).toHaveLength(1);
    await agree();
    await screen.findByRole("region", { name: "Risposta" });
    expect(ai.requests).toHaveLength(2);
  });

  it("without a key shows the preview and the way to the keys, and sends nothing", async () => {
    const ai = fakeAi({ key: false });
    await openCapture("/assistant?ask=screen&screen=insights#review", await seeded(), { ai });
    expect((await screen.findByRole("link", { name: "Aggiungi una chiave AI" })).getAttribute("href")).toBe("/settings#ai-keys");
    expect(screen.queryByRole("button", { name: "Acconsento e invia" })).toBeNull();
    // A screen is explained with the app's texts alone.
    const exact = screen.getByTestId("exact-text").textContent;
    expect(exact).toContain("Schermata, descritta dall'app: Andamenti");
    expect(exact).not.toContain("kg");
    expect(ai.requests).toEqual([]);
  });
});

describe("An answer that cannot be trusted", () => {
  const ask = async (script: string) => {
    const test = await seeded();
    await start(test, [script]);
    await screen.findByRole("button", { name: "Corpo" });
    await chip("Corpo");
    await preview();
    await agree();
  };

  it("with a number of its own is put aside: the reason in front, the text closed and called not verified", async () => {
    await ask(answer(["Pesi 68 kg."]));
    expect(await screen.findByText("Conteneva un numero che non viene dai tuoi dati.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Risposta" })).toBeNull();
    expect(screen.getByText(/Pesi 68 kg/).closest("details")?.open).toBe(false);
    expect(screen.getByText("Testo scartato, non verificato")).toBeTruthy();
  });

  it("to a medical question shows the app's words, not the model's", async () => {
    await ask(JSON.stringify({ kind: "medical", paragraphs: ["Prendi un antinfiammatorio"] }));
    expect(await screen.findByText("A questo non rispondo")).toBeTruthy();
    expect(document.body.textContent).not.toContain("antinfiammatorio");
  });
});

describe("The history", () => {
  it("is deleted for good, with an undo, and enters the backups only by choice", async () => {
    const test = await seeded();
    const { router } = await start(test, [answer(["Tutto bene."])]);
    await screen.findByRole("button", { name: "Corpo" });
    await chip("Corpo");
    await preview();
    await agree();
    await screen.findByRole("region", { name: "Risposta" });
    await router.navigate("/assistant");
    const inBackups = await screen.findByRole("switch", { name: "Includi nei backup" });
    expect(inBackups.getAttribute("aria-checked")).toBe("false");
    const { backupOptions } = await import("../../data/assistant-backup");
    expect(backupOptions()).toEqual({ includeLocal: [] });
    await userEvent.click(inBackups);
    expect(backupOptions()).toEqual({ includeLocal: [ASSISTANT_COLLECTION] });

    await userEvent.click(screen.getByRole("button", { name: "Elimina tutte" }));
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect(await test.runtime.data.store.list(ASSISTANT_COLLECTION)).toEqual([]));
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await test.runtime.data.store.list(ASSISTANT_COLLECTION)).toHaveLength(1));
  });
});

describe("The screens explained", () => {
  it.each(GUIDED_SCREENS)("%s: whole texts, no hole left to fill, in both languages", (name) => {
    for (const locale of ["it", "en"] as const) {
      const texts = guideOf(name, locale);
      expect(texts.length).toBeGreaterThan(1);
      for (const text of texts) expect(text).not.toMatch(/^$|\{\w+\}/);
    }
  });
});
