import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";

/* Vector of docs/SCIENTIFIC_METHODS.md, SCI-NU-05 and SCI-NU-06: 70 kg, 180 min, another session soon. */
let test: TestRuntime;
const user = userEvent.setup({ advanceTimers: () => undefined });
const body = (): string => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  test = await createTestRuntime();
});
afterEach(() => vi.useRealTimers());
const weigh = () => put(test, "weigh_ins", uuid(400), { id: uuid(400), day: "2026-10-30", weightKg: 70, source: "manual" });

describe("Fueling", () => {
  it("asks for what is missing, then gives the published intervals and keeps the session in the address", async () => {
    const router = await open("/meals/fueling", test);
    expect(screen.getByText("Scrivi durata e peso")).toBeTruthy();
    await user.type(screen.getByLabelText("Ore"), "3");
    await user.type(screen.getByLabelText("Peso (kg)"), "70");
    await user.click(screen.getByRole("switch", { name: /entro 4 ore/ }));
    await waitFor(() => expect(router.state.location.search).toBe("?min=180&kg=70&next=1"));
    for (const text of ["60–90 g/h", "180–270 g in tutto", "400–800 ml/h", "300–600 mg/h", "70–280 g", "70–84 g/h", "30–50 g/h"]) expect(body()).toContain(text);
    await user.type(screen.getByLabelText(/Peso perso/), "1,2");
    await waitFor(() => expect(body()).toMatch(/1\.?800 ml/));
  });

  it("starts from the last weigh-in and offers the long planned workouts", async () => {
    await weigh();
    await put(test, "planned_workouts", uuid(401), { id: uuid(401), day: "2026-11-05", title: "Lungo", sport: "run", script: "- 2h", durationSeconds: 7200, source: "local", sync: "local-only" });
    await open("/meals/fueling", test);
    expect(screen.getByLabelText<HTMLInputElement>("Peso (kg)").value).toBe("70");
    await user.click(await screen.findByRole("button", { name: /Lungo/ }));
    await waitFor(() => expect(body()).toContain("30–60 g/h"));
    expect(body()).not.toContain("300–600 mg/h");
  });

  it("a short session needs nothing during, an impossible weight is refused", async () => {
    await open("/meals/fueling?min=45&kg=70", test);
    expect(screen.getByText(/Fino a un'ora non servono carboidrati/)).toBeTruthy();
    await user.type(screen.getByLabelText("Peso (kg)"), "000");
    expect(await screen.findByText(/non è plausibile/)).toBeTruthy();
  });
});

describe("Supplements: evidence", () => {
  it("shows the doses for the weight and the safety limit of caffeine", async () => {
    await weigh();
    await open("/meals/supplements", test);
    const rows = within(await screen.findByRole("list", { name: "Dosi degli studi" })).getAllByRole("listitem").map((li) => (li.textContent ?? "").replace(/\u00a0/g, " "));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatch(/Caffeina.*60 minuti prima.*200 mg in una volta.*210–420 mga dose/);
    expect(rows[3]).toMatch(/Beta-alanina.*4,6 gal giorno/);
    expect(rows[4]).toMatch(/14–28 g/);
  });
  it("without a weight it asks for it and invents nothing", async () => {
    await open("/meals/supplements", test);
    expect(screen.queryByRole("list", { name: "Dosi degli studi" })).toBeNull();
    expect(screen.getByText("Le dosi dipendono dal peso.")).toBeTruthy();
  });
});
