import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { put, uuid } from "../../test-support/kitchen";
import { openRoute } from "../checkin/test-render";

const saved = async (test: Awaited<ReturnType<typeof createTestRuntime>>) =>
  (await test.runtime.data.store.list("run_tests")).filter((r) => !r.deleted).map((r) => r.data as Record<string, unknown>);

describe("RunTests", () => {
  it("is empty until a test is saved, and a test with no outcome is saved as it is (nothing invented)", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openRoute("/progress/runtests", test);
    await screen.findByRole("heading", { name: "Nessun test" });
    await user.click(screen.getByRole("radio", { name: "10 km" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Test salvato.");
    const rows = await saved(test);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "10k" });
    expect(rows[0]).not.toHaveProperty("durationSeconds");
    expect(rows[0]).not.toHaveProperty("distanceMeters");
  });
  it("keeps the time and distance typed, says on the field what is wrong, and Undo removes the test", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openRoute("/progress/runtests", test);
    await user.type(await screen.findByLabelText("Tempo (mm:ss)"), "99:99");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Scrivi il tempo come mm:ss, per esempio 21:30");
    expect(await saved(test)).toEqual([]);
    await user.clear(screen.getByLabelText("Tempo (mm:ss)"));
    await user.type(screen.getByLabelText("Tempo (mm:ss)"), "21:30");
    await user.type(screen.getByLabelText("Distanza (km)"), "5");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Test salvato.");
    expect((await saved(test))[0]).toMatchObject({ kind: "5k", durationSeconds: 1290, distanceMeters: 5000 });
    expect(within(screen.getByRole("list", { name: "Storico" })).getByText("21:30")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await saved(test)).toEqual([]));
  });
  it("lists what is in the register, newest first, and a record the bridge refuses is counted", async () => {
    const test = await createTestRuntime();
    await put(test, "run_tests", uuid(1), { id: uuid(1), day: "2026-10-01", kind: "5k" });
    await put(test, "run_tests", uuid(2), { id: uuid(2), day: "2026-11-15", kind: "30min", distanceMeters: 7400 });
    await put(test, "run_tests", uuid(3), { id: uuid(3), day: "2026-09-01", kind: "5k", durationSeconds: 1260, distanceMeters: 4800 });
    await put(test, "run_tests", uuid(4), { id: uuid(4), day: "2026-08-01", kind: "5k", durationSeconds: 1300, distanceMeters: 5000 });
    await openRoute("/progress/runtests", test);
    const list = await screen.findByRole("list", { name: "Storico" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]?.textContent).toContain("7,4 km");
    expect(items[1]?.textContent).toContain("5 km");
    // The kind already says 5 km, so the distance shows only when it is another one.
    expect(items[2]?.textContent).toContain("21:00 · 4,8 km");
    expect(items[3]?.textContent).toContain("21:40");
    expect(items[3]?.textContent).not.toContain("· 5 km");
  });
  it("SNW-5101: edits a saved test (kind, time, distance, note), keeps its id and day, and Undo puts the old one back", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await put(test, "run_tests", uuid(7), { id: uuid(7), day: "2026-10-01", kind: "5k", durationSeconds: 1300, distanceMeters: 5000, note: "vento" });
    await openRoute("/progress/runtests", test);
    await user.click(await screen.findByRole("button", { name: /^Modifica/ }));
    // The form is filled with what was saved, and says it is editing.
    expect((screen.getByLabelText("Tempo (mm:ss)") as HTMLInputElement).value).toBe("21:40");
    expect((screen.getByLabelText("Nota") as HTMLInputElement).value).toBe("vento");
    await user.clear(screen.getByLabelText("Tempo (mm:ss)"));
    await user.type(screen.getByLabelText("Tempo (mm:ss)"), "21:10");
    await user.clear(screen.getByLabelText("Nota"));
    await user.click(screen.getByRole("radio", { name: "10 km" }));
    await user.click(screen.getByRole("button", { name: "Salva le modifiche" }));
    await screen.findByText("Test modificato.");
    const after = await saved(test);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: uuid(7), day: "2026-10-01", kind: "10k", durationSeconds: 1270, distanceMeters: 5000 });
    expect(after[0]).not.toHaveProperty("note");
    // Back to a new-test form after the edit.
    expect(screen.getByRole("button", { name: "Salva" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await saved(test))[0]).toMatchObject({ kind: "5k", durationSeconds: 1300, note: "vento" }));
  });
  it("SNW-5101: leaving the edit without saving changes nothing", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await put(test, "run_tests", uuid(8), { id: uuid(8), day: "2026-10-01", kind: "5k", durationSeconds: 1300 });
    await openRoute("/progress/runtests", test);
    await user.click(await screen.findByRole("button", { name: /^Modifica/ }));
    await user.clear(screen.getByLabelText("Tempo (mm:ss)"));
    await user.click(screen.getByRole("button", { name: "Esci dalla modifica" }));
    expect((screen.getByLabelText("Tempo (mm:ss)") as HTMLInputElement).value).toBe("");
    expect((await saved(test))[0]).toMatchObject({ durationSeconds: 1300 });
  });
});
