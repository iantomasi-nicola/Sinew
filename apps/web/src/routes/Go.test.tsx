import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { open } from "../test-support/kitchen";
import { createTestRuntime } from "../test-support/runtime";

afterEach(cleanup);

describe("Go (search and go)", () => {
  it("finds «Today's supplements» among the gestures of the day and leads to the doses of today (SNW-1174)", async () => {
    await open("/go", await createTestRuntime());
    const search = await screen.findByRole("combobox");
    await userEvent.type(search, "integratori");
    const option = await screen.findByRole("option", { name: /Integratori di oggi/ });
    expect(option).toBeTruthy();
    await userEvent.click(option);
    expect(await screen.findByRole("heading", { level: 1, name: "Integratori" })).toBeTruthy();
  });
});
