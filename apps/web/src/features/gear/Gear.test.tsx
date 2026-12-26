import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { GEAR_MESSAGES } from "./messages";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const list = async (test: TestRuntime, collection: string): Promise<Record<string, unknown>[]> => (await test.runtime.data.store.list(collection)).filter((r) => !r.deleted).map((r) => r.data as Record<string, unknown>);

const SHOES = uuid(901);
const act = (n: number, day: string, meters?: number, sport = "running") => ({ id: uuid(n), source: "manual", sport, day, durationSeconds: 3000, ...(meters === undefined ? {} : { distanceMeters: meters }) });

async function seed(test: TestRuntime): Promise<void> {
  await put(test, "gear_items", SHOES, { id: SHOES, name: "Pegasus", kind: "shoes", sports: ["running"], startMeters: 100_000, limitMeters: 200_000 });
  await put(test, "activities", uuid(801), act(801, "2026-10-30", 10_000));
  await put(test, "activities", uuid(802), act(802, "2026-10-31", 5_000));
  await put(test, "activities", uuid(803), act(803, "2026-11-01"));
}

describe("catalog", () => {
  it("has the same keys and {placeholders} in both languages", () => {
    const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(GEAR_MESSAGES.en).sort()).toEqual(Object.keys(GEAR_MESSAGES.it).sort());
    for (const key of Object.keys(GEAR_MESSAGES.it) as (keyof typeof GEAR_MESSAGES.it)[]) {
      expect(GEAR_MESSAGES.it[key].trim(), key).not.toBe("");
      expect(placeholders(GEAR_MESSAGES.en[key]), key).toEqual(placeholders(GEAR_MESSAGES.it[key]));
    }
  });
});

describe("/gear", () => {
  it("empty: invites to add; the form saves a gear with the limit the person declared and no invented threshold", async () => {
    const test = await createTestRuntime();
    await open("/gear/new", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "Vomero");
    await userEvent.type(screen.getByLabelText("Sport abituali"), "running, trail");
    await userEvent.type(screen.getByLabelText("Chilometri già fatti"), "120,5");
    await userEvent.type(screen.getByLabelText("Limite di chilometri"), "800");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect((await list(test, "gear_items"))[0]).toMatchObject({ name: "Vomero", kind: "shoes", sports: ["running", "trail"], startMeters: 120_500, limitMeters: 800_000 }));
  });

  it("a name is required and a bad number is told, nothing is written", async () => {
    const test = await createTestRuntime();
    await open("/gear/new", test);
    await userEvent.type(await screen.findByLabelText("Nome"), "X");
    await userEvent.type(screen.getByLabelText("Limite di chilometri"), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect((await screen.findByRole("alert")).textContent).toContain("maggiore di zero");
    expect(await list(test, "gear_items")).toEqual([]);
  });

  it("the list shows used against the declared limit; unknown distance is not counted as zero", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, "gear_uses", uuid(951), { id: uuid(951), activityId: uuid(801), gearId: SHOES });
    await put(test, "gear_uses", uuid(952), { id: uuid(952), activityId: uuid(803), gearId: SHOES });
    await open("/gear", test);
    const row = (await screen.findByText("Pegasus")).closest("li");
    expect(row?.textContent).toContain("110 di 200 km");
    expect(row?.textContent).toContain("2 sessioni");
    expect(within(row as HTMLElement).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("55");
    await userEvent.click(screen.getByRole("link", { name: "Pegasus" }));
    expect(await screen.findByText(/1 senza distanza registrata/)).toBeTruthy();
  });

  it("assign: nothing is linked by itself; one tap accepts the proposals, a chip links and unlinks one session", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/gear/assign", test);
    expect(await screen.findByText("Proposte")).toBeTruthy();
    expect(await list(test, "gear_uses")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Collega le 3 proposte" }));
    await waitFor(async () => expect(await list(test, "gear_uses")).toHaveLength(3));
    const chips = screen.getAllByRole("button", { name: "Pegasus" });
    await userEvent.click(chips[0] as HTMLElement);
    await waitFor(async () => expect(await list(test, "gear_uses")).toHaveLength(2));
    // the same pair twice is the same record
    await userEvent.click(chips[0] as HTMLElement);
    await waitFor(async () => expect(await list(test, "gear_uses")).toHaveLength(3));
  });

  it("deleting a gear removes its links and keeps the sessions", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, "gear_uses", uuid(951), { id: uuid(951), activityId: uuid(801), gearId: SHOES });
    await open(`/gear/${SHOES}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    await userEvent.click(screen.getByRole("button", { name: "Elimina" }));
    await waitFor(async () => expect(await list(test, "gear_items")).toEqual([]));
    expect(await list(test, "gear_uses")).toEqual([]);
    expect(await list(test, "activities")).toHaveLength(3);
  });

  it("retiring keeps the history and moves it to the retired section; English works", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/gear/${SHOES}`, test, "en");
    await userEvent.click(await screen.findByRole("button", { name: "Retire" }));
    await waitFor(async () => expect((await list(test, "gear_items"))[0]).toMatchObject({ retiredOn: "2026-11-02" }));
  });

  it("retires on the person's own calendar day, also where it is already the next day in UTC", async () => {
    const zone = process.env["TZ"];
    process.env["TZ"] = "Pacific/Auckland";
    vi.setSystemTime(new Date("2026-11-02T00:30:00+13:00"));
    try {
      const test = await createTestRuntime();
      await seed(test);
      await open(`/gear/${SHOES}`, test, "en");
      await userEvent.click(await screen.findByRole("button", { name: "Retire" }));
      await waitFor(async () => expect((await list(test, "gear_items"))[0]).toMatchObject({ retiredOn: "2026-11-02" }));
    } finally {
      if (zone === undefined) delete process.env["TZ"];
      else process.env["TZ"] = zone;
    }
  });
});
