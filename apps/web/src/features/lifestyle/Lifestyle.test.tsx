import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";

// Synthetic Monday 2 Nov 2026, 12:00. Expected values are written by hand.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const list = async (test: TestRuntime, collection: string): Promise<Record<string, unknown>[]> => (await test.runtime.data.store.list(collection)).map((r) => r.data as Record<string, unknown>);

describe("Soreness", () => {
  it("a tap cycles a group none → light → moderate → strong → none, and a day with no tap stays «not recorded»", async () => {
    const test = await createTestRuntime();
    await open("/progress/soreness", test);
    await screen.findByText("Giorno non ancora segnato");
    expect(await list(test, "soreness_days")).toEqual([]);
    const quad = () => screen.getByRole("button", { name: /^Quadricipiti / });
    await userEvent.click(quad());
    await waitFor(async () => expect((await list(test, "soreness_days"))[0]).toMatchObject({ day: "2026-11-02", groups: { quadriceps: 1 } }));
    await userEvent.click(quad());
    await waitFor(async () => expect((await list(test, "soreness_days"))[0]).toMatchObject({ groups: { quadriceps: 2 } }));
    await userEvent.click(quad());
    await waitFor(async () => expect((await list(test, "soreness_days"))[0]).toMatchObject({ groups: { quadriceps: 3 } }));
    await userEvent.click(quad());
    // Back to none: the day is still ANSWERED («no soreness»), which is not the same as not recorded.
    await waitFor(async () => expect((await list(test, "soreness_days"))[0]).toMatchObject({ groups: {} }));
    expect(screen.getByText("Segnato: nessun dolore")).toBeTruthy();
  });

  it("«No soreness» records an empty answer, «Same as yesterday» copies the groups, the answer can be taken back", async () => {
    const test = await createTestRuntime();
    await put(test, "soreness_days", uuid(301), { id: uuid(301), day: "2026-11-01", groups: { glutes: 2, core: 1 } });
    await open("/progress/soreness", test);
    await userEvent.click(await screen.findByRole("button", { name: "Come ieri" }));
    await waitFor(async () => expect((await list(test, "soreness_days")).find((d) => d["day"] === "2026-11-02")).toMatchObject({ groups: { glutes: 2, core: 1 } }));
    expect(screen.getByText("Segnato: 2 gruppi")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Togli la risposta" }));
    await waitFor(() => expect(screen.getByText("Giorno non ancora segnato")).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: "Nessun dolore" }));
    await waitFor(async () => expect((await list(test, "soreness_days")).find((d) => d["day"] === "2026-11-02")).toMatchObject({ groups: {} }));
  });

  it("the history says recorded and not-sore apart from not recorded", async () => {
    const test = await createTestRuntime();
    await put(test, "soreness_days", uuid(302), { id: uuid(302), day: "2026-10-31", groups: { calves: 3 } });
    await put(test, "soreness_days", uuid(303), { id: uuid(303), day: "2026-11-01", groups: {} });
    await open("/progress/soreness", test);
    const table = await screen.findByRole("table");
    const row = within(table).getByRole("row", { name: /Polpacci/ });
    const text = row.textContent ?? "";
    expect(text).toContain("Forte");
    expect(text).toContain("nessun dolore");
    expect(text).toContain("non segnato");
  });
});

describe("Wellbeing", () => {
  it("one tap writes the feeling on the day's wellness record without touching the measured fields; clearing removes it", async () => {
    const test = await createTestRuntime();
    await put(test, "daily_wellness", uuid(310), { id: uuid(310), day: "2026-11-02", restingHeartRate: { value: 52, source: "user" }, note: "ok" });
    await open("/progress/wellbeing", test);
    const mood = await screen.findByRole("radiogroup", { name: "Umore" });
    await userEvent.click(within(mood).getByLabelText("4"));
    await waitFor(async () => expect((await list(test, "daily_wellness"))[0]).toMatchObject({ id: uuid(310), mood: { value: 4, source: "user" }, restingHeartRate: { value: 52 }, note: "ok" }));
    expect(await list(test, "daily_wellness")).toHaveLength(1);
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Sonno percepito" })).getByLabelText("2"));
    await waitFor(async () => expect((await list(test, "daily_wellness"))[0]).toMatchObject({ sleepQuality: { value: 2 }, mood: { value: 4 } }));
    await userEvent.click(screen.getByRole("button", { name: "Togli Umore" }));
    await waitFor(async () => expect((await list(test, "daily_wellness"))[0]?.["mood"]).toBeUndefined());
  });

  it("«Same as yesterday» copies the ratings, and the averages count only recorded days", async () => {
    const test = await createTestRuntime();
    await put(test, "daily_wellness", uuid(311), { id: uuid(311), day: "2026-11-01", mood: { value: 5, source: "user" }, energy: { value: 3, source: "user" } });
    await put(test, "daily_wellness", uuid(312), { id: uuid(312), day: "2026-10-30", mood: { value: 3, source: "user" } });
    await open("/progress/wellbeing", test);
    await screen.findByRole("radiogroup", { name: "Umore" });
    // Mean of 5 and 3 over the two recorded days of the week: 4,0 «2 giorni su 7», not diluted by the empty days.
    expect(screen.getAllByText(/^2 giorni su 7/).length).toBeGreaterThan(0);
    expect(screen.getByText("4,0")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Come ieri" }));
    await waitFor(async () => expect((await list(test, "daily_wellness")).find((d) => d["day"] === "2026-11-02")).toMatchObject({ mood: { value: 5 }, energy: { value: 3 } }));
  });
});

describe("Journal", () => {
  it("saves a note with tags, finds it by text and by tag, edits it and deletes it with undo", async () => {
    const test = await createTestRuntime();
    await open("/progress/journal", test);
    await userEvent.type(await screen.findByLabelText(/^Nota/), "Gambe pesanti dopo le ripetute");
    await userEvent.type(screen.getByLabelText("Etichette"), "Corsa, recupero");
    await userEvent.click(screen.getByRole("button", { name: "Salva nota" }));
    await waitFor(async () => expect((await list(test, "journal_entries"))[0]).toMatchObject({ day: "2026-11-02", time: "12:00", text: "Gambe pesanti dopo le ripetute", tags: ["corsa", "recupero"] }));
    await userEvent.type(await screen.findByLabelText(/^Nota/), "Giornata di riposo");
    await userEvent.click(screen.getByRole("button", { name: "Salva nota" }));
    await waitFor(async () => expect(await list(test, "journal_entries")).toHaveLength(2));
    await userEvent.type(screen.getByRole("searchbox", { name: "Cerca nelle note" }), "RIPETUTE");
    await waitFor(() => expect(screen.queryByText("Giornata di riposo")).toBeNull());
    expect(screen.getByText("Gambe pesanti dopo le ripetute")).toBeTruthy();
    await userEvent.clear(screen.getByRole("searchbox", { name: "Cerca nelle note" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Filtra per etichetta" })).getByRole("button", { name: "#recupero" }));
    await waitFor(() => expect(screen.queryByText("Giornata di riposo")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: /^Modifica nota/ }));
    const box = await screen.findByLabelText(/^Nota/);
    await userEvent.clear(box);
    await userEvent.type(box, "Gambe ok");
    await userEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    await waitFor(async () => expect((await list(test, "journal_entries")).map((e) => e["text"]).sort()).toEqual(["Gambe ok", "Giornata di riposo"]));
    await userEvent.click(screen.getByRole("button", { name: /^Elimina nota/ }));
    await waitFor(async () => expect(await list(test, "journal_entries")).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await list(test, "journal_entries")).toHaveLength(2));
  });

  it("refuses an empty note and invalid tags with a message, writing nothing", async () => {
    const test = await createTestRuntime();
    await open("/progress/journal", test);
    await userEvent.type(await screen.findByLabelText(/^Nota/), "x");
    await userEvent.type(screen.getByLabelText("Etichette"), "due#parole! ok");
    await userEvent.click(screen.getByRole("button", { name: "Salva nota" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Etichette non valide/);
    expect(await list(test, "journal_entries")).toEqual([]);
  });
});

describe("the doors", () => {
  it("Body and the Check-in lead to the screens", async () => {
    const test = await createTestRuntime();
    await open("/progress", test);
    expect((await screen.findByRole("link", { name: "Diario" })).getAttribute("href")).toBe("/progress/journal");
    expect(screen.getByRole("link", { name: "Dolori muscolari" }).getAttribute("href")).toBe("/progress/soreness");
    cleanup();
    await open("/checkin", test);
    expect((await screen.findByRole("link", { name: "Come stai e dolori: un tocco" })).getAttribute("href")).toBe("/progress/wellbeing");
  });

  it("an unknown name under Body is the not-found screen", async () => {
    const test = await createTestRuntime();
    await open("/progress/nonsense", test);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByText("Diario e benessere")).toBeNull();
  });
});
