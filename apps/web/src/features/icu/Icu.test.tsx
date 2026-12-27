import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { ICU_MESSAGES } from "./messages";
import { resetIcuStatus } from "./state";
import { answers, connect, FAKE_ATHLETE, FAKE_KEY, NOW } from "./test-support";
import { openIcu } from "./test-render";
import { runIcuSync } from "./sync";
import { createFetchIcuClient } from "./client";
import { fakeFetch } from "./test-support";

beforeEach(() => {
  localStorage.clear();
  resetIcuStatus();
});

describe("catalog", () => {
  it("has the same keys and the same {placeholders} in Italian and English, and no empty text", () => {
    const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(ICU_MESSAGES.en).sort()).toEqual(Object.keys(ICU_MESSAGES.it).sort());
    for (const key of Object.keys(ICU_MESSAGES.it) as (keyof typeof ICU_MESSAGES.it)[]) {
      expect(ICU_MESSAGES.it[key].trim(), key).not.toBe("");
      expect(ICU_MESSAGES.en[key].trim(), key).not.toBe("");
      expect(placeholders(ICU_MESSAGES.en[key]), key).toEqual(placeholders(ICU_MESSAGES.it[key]));
    }
  });
});

describe("/intervals", () => {
  it("without credentials invites to connect and asks nothing", async () => {
    const test = await createTestRuntime();
    const { calls } = await openIcu("/intervals", test, () => answers());
    expect(await screen.findByText("Collega intervals.icu")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Collega" }).getAttribute("href")).toBe("/intervals/connect");
    expect(calls).toHaveLength(0);
  });

  it("connected: refresh now reads, then lists what came, each number once, and the doors to the details", async () => {
    const test = await createTestRuntime();
    await connect(test);
    const { calls } = await openIcu("/intervals", test, () => answers());
    await userEvent.click(await screen.findByRole("button", { name: "Aggiorna ora" }));
    await screen.findByText(/Ultimo aggiornamento/);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.init?.method === "GET")).toBe(true);
    // 2 activities, 1 planned workout, 1 day of steps + 1 resting heart rate day (weight is off).
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(rows.find((r) => r.startsWith("Attività"))).toContain("2");
    expect(rows.find((r) => r.startsWith("Allenamenti pianificati"))).toContain("1");
    expect(rows.find((r) => r.startsWith("Peso e passi"))).toContain("2");
    expect(screen.getByRole("link", { name: "Non importato" })).toBeTruthy();
  });

  it("an error is told in words, the data already saved stays, and a key is never printed", async () => {
    const test = await createTestRuntime();
    await connect(test);
    const ok = fakeFetch(() => answers());
    await runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: ok.fetch }), now: () => NOW, online: () => true });
    await openIcu("/intervals", test, () => new Response("", { status: 401 }));
    await userEvent.click(await screen.findByRole("button", { name: "Aggiorna ora" }));
    expect((await screen.findByRole("alert")).textContent).toContain("non accetta la chiave");
    expect(screen.getAllByRole("listitem").some((li) => (li.textContent ?? "").startsWith("Attività"))).toBe(true);
    expect(document.body.textContent).not.toContain(FAKE_KEY);
  });

  it("is available in English", async () => {
    const test = await createTestRuntime();
    await openIcu("/intervals", test, () => answers(), "en");
    expect(await screen.findByText("Connect intervals.icu")).toBeTruthy();
  });
});

describe("/intervals/connect", () => {
  it("refuses a malformed ID or key with a message and saves nothing", async () => {
    const test = await createTestRuntime();
    await openIcu("/intervals/connect", test, () => answers());
    await userEvent.type(await screen.findByLabelText("ID atleta"), "bad id!");
    await userEvent.type(screen.getByLabelText("Chiave API"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Salva e collega" }));
    expect(await screen.findByText(/L'ID atleta non sembra valido/)).toBeTruthy();
    expect(screen.getByText(/La chiave non sembra valida/)).toBeTruthy();
    expect(await test.store.secrets()).toEqual({});
  });

  it("saves both on the device only, goes to the hub and reads at once", async () => {
    const test = await createTestRuntime();
    const { router, calls } = await openIcu("/intervals/connect", test, () => answers());
    await userEvent.type(await screen.findByLabelText("ID atleta"), FAKE_ATHLETE);
    await userEvent.type(screen.getByLabelText("Chiave API"), FAKE_KEY);
    await userEvent.click(screen.getByRole("button", { name: "Salva e collega" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/intervals"));
    expect(Object.values(await test.store.secrets()).sort()).toEqual([FAKE_ATHLETE, FAKE_KEY].sort());
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(JSON.stringify(await test.store.allRecords())).not.toContain(FAKE_KEY);
    expect(JSON.stringify(await test.store.outbox())).not.toContain(FAKE_KEY);
  });

  it("shows the key masked, tests the connection, and disconnecting deletes both from the device", async () => {
    const test = await createTestRuntime();
    await connect(test);
    await openIcu("/intervals/connect", test, () => answers());
    expect(await screen.findByText("••••etic")).toBeTruthy();
    expect(document.body.textContent).not.toContain(FAKE_KEY);
    await userEvent.click(screen.getByRole("button", { name: "Prova la connessione" }));
    expect(await screen.findByText(/Funziona/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Scollega da questo dispositivo" }));
    expect(await screen.findByText(/Credenziali eliminate/)).toBeTruthy();
    expect(await test.store.secrets()).toEqual({});
    expect(screen.getByLabelText("Chiave API")).toBeTruthy();
  });

  it("a rejected key fails the test with a clear line", async () => {
    const test = await createTestRuntime();
    await connect(test);
    await openIcu("/intervals/connect", test, () => new Response("", { status: 401 }));
    await userEvent.click(await screen.findByRole("button", { name: "Prova la connessione" }));
    expect(await screen.findByText(/non accetta la chiave/)).toBeTruthy();
  });

  it("the weight switch is off by default and turns on", async () => {
    const test = await createTestRuntime();
    await openIcu("/intervals/connect", test, () => answers());
    const sw = await screen.findByRole("switch", { name: /Importa il peso/ });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });
});

describe("detail screens", () => {
  async function seeded(importWeight = false) {
    const test = await createTestRuntime();
    await connect(test);
    const { updateIcuState } = await import("./state");
    updateIcuState({ importWeight });
    const fake = fakeFetch(() => answers());
    await runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: fake.fetch }), now: () => NOW, online: () => true });
    return test;
  }

  it("activities: sport, day, duration, distance and the device's kcal, with the note on energy", async () => {
    const test = await seeded();
    await openIcu("/intervals/activities", test, () => answers());
    const run = (await screen.findByText("Morning run")).closest("li");
    const facts = run?.textContent?.replaceAll("\u00a0", " ");
    expect(facts).toContain("Corsa · ");
    expect(facts).toContain("50 min");
    expect(facts).toContain("9 km");
    expect(run?.textContent).toContain("600");
    expect(run?.textContent).toContain("kcal del dispositivo");
    expect(screen.getByText(/non si sommano ai passi/)).toBeTruthy();
  });

  it("planned: the workout with its duration; no button writes anything", async () => {
    const test = await seeded();
    await openIcu("/intervals/planned", test, () => answers());
    const row = (await screen.findByText("Easy run")).closest("li");
    expect(row?.textContent).toContain("30 min");
    expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Invia a intervals|Send to intervals/);
  });

  it("wellness: steps of the whole day with their note; weight only when switched on", async () => {
    const test = await seeded(false);
    const first = await openIcu("/intervals/wellness", test, () => answers());
    expect(await screen.findByText(/dell'intera giornata/)).toBeTruthy();
    expect(screen.getByText("9000")).toBeTruthy();
    expect(screen.getByText(/Il peso non viene importato/)).toBeTruthy();
    first.unmount();
    resetIcuStatus();
    const on = await seeded(true);
    await openIcu("/intervals/wellness", on, () => answers());
    const kg = await screen.findByText("70,5 kg");
    expect(within(kg.closest("li") as HTMLElement).getByText("da intervals.icu")).toBeTruthy();
  });

  it("issues: the dropped item with its reason and the items left out, each in words", async () => {
    const test = await seeded();
    await openIcu("/intervals/issues", test, () => answers());
    expect(await screen.findByText("Scartato e messo da parte")).toBeTruthy();
    expect(screen.getByText("Non è un allenamento (gara, nota…)")).toBeTruthy();
    expect(screen.getByText("Zero passi: non registrati")).toBeTruthy();
  });

  it("issues before any read says so", async () => {
    const test = await createTestRuntime();
    await openIcu("/intervals/issues", test, () => answers());
    expect(await screen.findByText("Nessun aggiornamento ancora")).toBeTruthy();
  });
});
