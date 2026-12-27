import { mergeSessions, putRecord, sessionFromData } from "@sinew/data";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import type { IcuRead } from "./client";
import { ACTIVITIES } from "./collections";
import { resetRemovals, setRemovals } from "./removals";
import { saveSession } from "./session-actions";
import { SESSION_MESSAGES } from "./session-messages";
import { resetIcuStatus } from "./state";
import { connect, NOW } from "./test-support";
import { openIcuWith } from "./test-render";

/* The screens of Q2 (b) and Q3 (b), with synthetic sessions and a fake intervals.icu. */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  resetIcuStatus();
  resetRemovals();
});
afterEach(() => {
  vi.useRealTimers();
});

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const remote = (n: number, over: { distanceMeters?: number; durationSeconds?: number; name?: string } = {}) => {
  const { name = `Corsa ${n}`, ...values } = over;
  return { activity: { id: uuid(n), source: "intervals" as const, externalId: `i${n}`, sport: "running", day: "2026-10-2" + String(n % 8), startMinute: 420, durationSeconds: 3000, distanceMeters: 10234.56, ...values } as never, name };
};
async function importAll(test: TestRuntime, items: readonly ReturnType<typeof remote>[]): Promise<void> {
  for (const put of mergeSessions(await test.store.list(ACTIVITIES), items).puts) expect((await putRecord(test.runtime.data.ctx, put.key, put.data)).ok).toBe(true);
}
const stored = async (test: TestRuntime, n: number) => {
  const made = sessionFromData((await test.store.get({ collection: ACTIVITIES, id: uuid(n) }))?.data);
  if (!made.ok) throw new Error("no session");
  return made.value;
};
async function withConflict(): Promise<TestRuntime> {
  const test = await createTestRuntime();
  await connect(test);
  await importAll(test, [remote(1), remote(2)]);
  expect((await saveSession(test.runtime.data.ctx, uuid(1), { distanceMeters: 10000, durationSeconds: 2900 })).ok).toBe(true);
  await importAll(test, [remote(1, { distanceMeters: 10400, durationSeconds: 3100 }), remote(2)]);
  return test;
}
/** An intervals.icu with these activities and nothing else; one that is not listed is «not found». */
const world = (activities: () => readonly { id: string }[]) => ({
  calls: [],
  fetch: (async (input: RequestInfo | URL) => {
    const parts = new URL(String(input)).pathname.split("/");
    if (parts.at(-2) === "activity") return new Response("{}", { status: activities().some((a) => a.id === parts.at(-1)) ? 200 : 404 });
    return new Response(JSON.stringify((parts.at(-1) as keyof IcuRead) === "activities" ? activities() : []));
  }) as typeof fetch,
});
const open = (path: string, test: TestRuntime) => openIcuWith(path, test, world(() => []));

describe("catalog of the sessions", () => {
  it("has the same keys and placeholders in both languages", () => {
    const holes = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(SESSION_MESSAGES.en).sort()).toEqual(Object.keys(SESSION_MESSAGES.it).sort());
    for (const key of Object.keys(SESSION_MESSAGES.it) as (keyof typeof SESSION_MESSAGES.it)[]) expect(holes(SESSION_MESSAGES.en[key]), key).toEqual(holes(SESSION_MESSAGES.it[key]));
  });
});

describe("/intervals/conflicts", () => {
  it("shows the two versions side by side; «use intervals.icu» takes them all, and Undo brings the conflict back", async () => {
    const test = await withConflict();
    await open("/intervals/conflicts", test);
    const table = await screen.findByRole("table", { name: "Corsa 1" });
    const row = within(table).getByRole("row", { name: /Distanza/ });
    expect(within(row).getAllByRole("cell").map((c) => c.textContent?.replace(/\s/g, " "))).toEqual(["10 km", "10,4 km"]);
    await userEvent.click(screen.getByRole("button", { name: "Usa intervals.icu" }));
    await screen.findByText("Nessun conflitto");
    expect(await stored(test, 1)).toMatchObject({ activity: { distanceMeters: 10400, durationSeconds: 3100 }, edits: {} });
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByRole("table", { name: "Corsa 1" });
    expect((await stored(test, 1)).activity.distanceMeters).toBe(10000);
  });

  it("value by value: one mine, one of intervals.icu", async () => {
    const test = await withConflict();
    await open("/intervals/conflicts", test);
    await userEvent.click(await screen.findByText("Scegli dato per dato"));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Durata" })).getByRole("radio", { name: /intervals\.icu/ }));
    await userEvent.click(screen.getByRole("button", { name: "Applica le scelte" }));
    await screen.findByText("Nessun conflitto");
    expect((await stored(test, 1)).activity).toMatchObject({ distanceMeters: 10000, durationSeconds: 3100 });
  });
});

describe("where the choices are signalled", () => {
  it.each([["/intervals", "1"], ["/intervals/connect", "1"]])("%s has a row with how many conflicts", async (path, count) => {
    const test = await withConflict();
    await open(path, test);
    const link = await screen.findByRole("link", { name: "Conflitti" });
    expect(link.getAttribute("href")).toBe("/intervals/conflicts");
    expect(link.closest("li")?.textContent).toContain(count);
  });

  it("Ctrl K offers them only while there are some", async () => {
    const test = await withConflict();
    const { unmount } = await open("/go", test);
    expect(await screen.findByText("Conflitti con intervals.icu (1)")).toBeTruthy();
    unmount();
    const clean = await createTestRuntime();
    await open("/go", clean);
    expect(screen.queryByText(/Conflitti con intervals/)).toBeNull();
  });
});

describe("removed on intervals.icu", () => {
  const list = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: `i${from + i}`, start_date_local: `2026-10-2${(from + i) % 8}T07:00:00`, type: "Run", name: `Corsa ${from + i}`, moving_time: 3000, distance: 9000 }));

  it("refresh takes it away and says so; Undo from the message brings it back as the person's own", async () => {
    const test = await createTestRuntime();
    await connect(test);
    let there = list(1, 10);
    await openIcuWith("/intervals", test, world(() => there));
    const refresh = await screen.findByRole("button", { name: "Aggiorna ora" });
    await userEvent.click(refresh);
    await waitFor(async () => expect(await test.store.list(ACTIVITIES)).toHaveLength(10));
    await waitFor(() => expect(screen.getByRole("button", { name: "Aggiorna ora" }).hasAttribute("disabled")).toBe(false));
    there = list(2, 10);
    await userEvent.click(screen.getByRole("button", { name: "Aggiorna ora" }));
    await screen.findByText("Tolta 1 sessione che non è più su intervals.icu.");
    expect(await test.store.list(ACTIVITIES)).toHaveLength(9);
    expect(screen.getByRole("link", { name: "Rimosse da intervals.icu" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await screen.findByText(/Ripristinate/);
    expect(await test.store.list(ACTIVITIES)).toHaveLength(10);
  });

  it("an empty answer is said in words and takes nothing", async () => {
    const test = await createTestRuntime();
    await connect(test);
    await importAll(test, [remote(1)]);
    await open("/intervals", test);
    await userEvent.click(await screen.findByRole("button", { name: "Aggiorna ora" }));
    expect(await screen.findByText(/risposta vuota: non tolgo nulla/)).toBeTruthy();
    expect(await test.store.list(ACTIVITIES)).toHaveLength(1);
  });

  it("too many at once: the list with the two answers; removing asks once more, and they can then be restored one by one", async () => {
    const test = await createTestRuntime();
    await connect(test);
    await importAll(test, [remote(1), remote(2), remote(3)]);
    await saveSession(test.runtime.data.ctx, uuid(1), { distanceMeters: 10000 });
    setRemovals({ kind: "confirm", ids: [uuid(1), uuid(2), uuid(3)] });
    await open("/intervals/removed", test);
    expect((await screen.findAllByText(/resta comunque/))).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Togli da Sinew (2)" }));
    expect(await test.store.list(ACTIVITIES)).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Togli" }));
    const restore = await screen.findAllByRole("button", { name: /^Ripristina: Corsa/ });
    expect(restore).toHaveLength(2);
    expect((await test.store.list(ACTIVITIES)).map((r) => r.id)).toEqual([uuid(1)]);
    await userEvent.click(restore[0] as HTMLElement);
    await waitFor(async () => expect(await test.store.list(ACTIVITIES)).toHaveLength(2));
  });
});

describe("correcting a session of intervals.icu", () => {
  it("only what changed becomes the person's: a rounded number left alone is not an edit; the origin is said in words; Undo", async () => {
    const test = await createTestRuntime();
    await importAll(test, [remote(1)]);
    await open(`/training/log/activity/${uuid(1)}?sheet=edit`, test);
    const name = await screen.findByLabelText(/^Nome/);
    await userEvent.clear(name);
    await userEvent.type(name, "Lungo lento");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Salva/ }));
    await screen.findByText("da intervals.icu, modificata da te");
    expect(await stored(test, 1)).toMatchObject({ name: "Lungo lento", activity: { source: "intervals", distanceMeters: 10234.56, durationSeconds: 3000 }, edits: { name: { imported: "Corsa 1" } } });
    expect(Object.keys((await stored(test, 1)).edits)).toEqual(["name"]);
    expect(within(screen.getByRole("region", { name: "Su intervals.icu" })).getByText("Corsa 1")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await stored(test, 1)).edits).toEqual({}));
  });
});
