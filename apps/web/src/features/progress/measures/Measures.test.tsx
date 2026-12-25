import { bodyMeasurementFromData } from "@sinew/data";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { openRoute } from "../../checkin/test-render";

const saved = async (test: Awaited<ReturnType<typeof createTestRuntime>>) =>
  (await test.runtime.data.store.list("body_measurements")).filter((r) => !r.deleted).map((r) => {
    const m = bodyMeasurementFromData(r.data);
    if (!m.ok) throw new Error(m.error);
    return m.value;
  });

describe("Measures", () => {
  it("saves only the filled sites, accepts a decimal comma, and Undo removes them again", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openRoute("/progress/measures", test);
    await user.type(await screen.findByLabelText("Vita (cm)"), "82,5");
    await user.type(screen.getByLabelText("Petto (cm)"), "101");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Misure salvate.");
    const rows = await saved(test);
    expect(rows.map((m) => [m.site, m.value]).sort()).toEqual([["chest", 101], ["waist", 82.5]]);
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await saved(test)).toHaveLength(0));
  });

  it("saving a site again on the same day replaces its record instead of adding one", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openRoute("/progress/measures", test);
    const waist = await screen.findByLabelText("Vita (cm)");
    await user.type(waist, "83");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Misura salvata.");
    await user.type(await screen.findByLabelText("Vita (cm)"), "82");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect((await saved(test)).map((m) => m.value)).toEqual([82]));
  });

  it("rejects an absurd value on the field and writes nothing", async () => {
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openRoute("/progress/measures", test);
    await user.type(await screen.findByLabelText("Vita (cm)"), "0");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Inserisci un numero tra 1 e 300");
    expect(await saved(test)).toHaveLength(0);
  });

  it("speaks English; a site never recorded is simply absent from the trend, not shown as zero", async () => {
    const test = await createTestRuntime();
    await openRoute("/progress/measures", test, "en");
    expect(await screen.findByRole("heading", { level: 1, name: "Body measurements" })).toBeTruthy();
    const form = screen.getByRole("form", { name: "Measurements of the day" });
    expect(within(form).getAllByRole("textbox")).toHaveLength(10);
    expect(screen.queryByRole("list", { name: "Trend" })).toBeNull();
    expect(screen.queryByText("0 cm")).toBeNull();
  });
});
