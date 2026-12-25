import { activityFromData, plannedWorkoutFromData, plannedWorkoutToData, putRecord } from "@sinew/data";
import { createPlannedWorkout, type IsoDate } from "@sinew/domain";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { createFetchIcuClient } from "./client";
import { CONNECTED_MESSAGES } from "./connected-messages";
import { parseStreams } from "./streams";
import { answers, connect, FAKE_ATHLETE, FAKE_KEY, NOW, type FakeCall } from "./test-support";
import { fakeFetch } from "./test-support";
import { openIcuWith } from "./test-render";
import { resetIcuStatus } from "./state";
import { runIcuSync } from "./sync";

beforeEach(() => {
  localStorage.clear();
  resetIcuStatus();
});

const CREDENTIALS = { athleteId: FAKE_ATHLETE, apiKey: FAKE_KEY };

/** A fetch that answers by method and path from a table; records every call. No network. */
function router(table: (call: { method: string; path: string; body: unknown }) => Response): { fetch: typeof fetch; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    return table({ method: init?.method ?? "GET", path: url.pathname.replace("/api/v1", ""), body });
  }) as typeof fetch;
  return { fetch: fetchFake, calls };
}
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status });

describe("catalog", () => {
  it("has the same keys and {placeholders} in both languages", () => {
    const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(CONNECTED_MESSAGES.en).sort()).toEqual(Object.keys(CONNECTED_MESSAGES.it).sort());
    for (const key of Object.keys(CONNECTED_MESSAGES.it) as (keyof typeof CONNECTED_MESSAGES.it)[]) {
      expect(CONNECTED_MESSAGES.it[key].trim(), key).not.toBe("");
      expect(placeholders(CONNECTED_MESSAGES.en[key]), key).toEqual(placeholders(CONNECTED_MESSAGES.it[key]));
    }
  });
});

describe("intervals.icu client: the new calls", () => {
  it("streams and event are GETs without a body, the key only in the header", async () => {
    const fake = router(() => json([]));
    const client = createFetchIcuClient({ fetch: fake.fetch });
    await client.streams(CREDENTIALS, "i1001");
    await client.event(CREDENTIALS, "9001");
    expect(fake.calls.map((c) => [c.init?.method, c.url.pathname])).toEqual([
      ["GET", "/api/v1/activity/i1001/streams.json"],
      ["GET", `/api/v1/athlete/${FAKE_ATHLETE}/events/9001`],
    ]);
    expect(fake.calls[0]?.url.searchParams.get("types")).toBe("time,distance,heartrate,velocity_smooth,altitude,cadence,watts,latlng");
    for (const c of fake.calls) {
      expect(c.init?.body).toBeUndefined();
      expect(c.url.href).not.toContain(FAKE_KEY);
      expect(new Headers(c.init?.headers).get("Authorization")).toBe(`Basic ${btoa(`API_KEY:${FAKE_KEY}`)}`);
    }
  });

  it("sendEvent is the only write: POST to create, PUT to update, JSON body, no key in the address, a refusal is a kind", async () => {
    const fake = router(({ method }) => (method === "POST" ? json({ id: 777 }) : new Response("secret", { status: 403 })));
    const client = createFetchIcuClient({ fetch: fake.fetch });
    expect(await client.sendEvent(CREDENTIALS, { kind: "create", body: { name: "x" } })).toEqual({ ok: true, value: { id: 777 } });
    expect(await client.sendEvent(CREDENTIALS, { kind: "update", eventId: "9001", body: { name: "y" } })).toEqual({ ok: false, error: { kind: "auth" } });
    expect(fake.calls.map((c) => [c.init?.method, c.url.pathname, c.init?.body])).toEqual([
      ["POST", `/api/v1/athlete/${FAKE_ATHLETE}/events`, '{"name":"x"}'],
      ["PUT", `/api/v1/athlete/${FAKE_ATHLETE}/events/9001`, '{"name":"y"}'],
    ]);
    for (const c of fake.calls) {
      expect(new Headers(c.init?.headers).get("Content-Type")).toBe("application/json");
      expect(c.url.href).not.toContain(FAKE_KEY);
    }
  });
});

describe("streams parsing", () => {
  it("keeps the valid streams under our names, drops the broken ones, refuses a non-list", () => {
    const got = parseStreams([
      { type: "time", data: [0, 1, 2] },
      { type: "heartrate", data: [120, null, 130] },
      { type: "velocity_smooth", data: ["x"] },
      { type: "latlng", data: [1, 2] },
      { type: "latlng", data: [45, 45.5], data2: [9, 9.5] },
      { nope: true },
    ]);
    expect(got).toEqual({ ok: true, value: { time: [0, 1, 2], heartrate: [120, null, 130], latitude: [45, 45.5], longitude: [9, 9.5] } });
    expect(parseStreams({ a: 1 }).ok).toBe(false);
  });
});

async function seededSync() {
  const test = await createTestRuntime();
  await connect(test);
  await runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: fakeFetch(() => answers()).fetch }), now: () => NOW, online: () => true });
  return test;
}

describe("/intervals/activities/:id", () => {
  it("downloads the streams only now, shows splits and heart rate, and stores nothing", async () => {
    const test = await seededSync();
    const rows = await test.store.list("activities");
    const mapped = rows.map((r) => activityFromData(r.data)).flatMap((r) => (r.ok ? [r.value] : []));
    const run = mapped.find((a) => a.sport === "running");
    expect(run?.externalId).toBe("i1001");
    const time = Array.from({ length: 2501 }, (_, i) => i);
    const fake = router(({ path }) =>
      path === "/activity/i1001/streams.json"
        ? json([{ type: "time", data: time }, { type: "distance", data: time.map((t) => t * 3) }, { type: "heartrate", data: time.map(() => 150) }, { type: "velocity_smooth", data: time.map(() => 3) }])
        : json([]),
    );
    const before = await test.store.allRecords();
    await openIcuWith(`/intervals/activities/${run?.id}`, test, fake);
    expect(await screen.findByText("Parziali al chilometro")).toBeTruthy();
    expect(screen.getByText("Km 1").closest("li")?.textContent).toContain("5:33 /km");
    expect(screen.getAllByText(/150/).length).toBeGreaterThan(0);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.init?.method).toBe("GET");
    expect(await test.store.allRecords()).toEqual(before);
    expect(document.body.textContent).not.toContain(FAKE_KEY);
  });

  it("an unreadable answer says so and shows no number; an error is told in words with a retry", async () => {
    const test = await seededSync();
    const run = (await test.store.list("activities")).map((r) => activityFromData(r.data)).flatMap((r) => (r.ok ? [r.value] : [])).find((a) => a.sport === "running");
    await openIcuWith(`/intervals/activities/${run?.id}`, test, router(() => json({ weird: true })));
    expect(await screen.findByText(/non sono leggibili/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
  });
});

describe("/intervals/send", () => {
  async function queued() {
    const test = await seededSync();
    const base = (await test.store.list("planned_workouts")).map((r) => plannedWorkoutFromData(r.data)).flatMap((r) => (r.ok ? [r.value] : []))[0];
    if (base === undefined) throw new Error("no planned workout");
    const moved = createPlannedWorkout({ id: base.id, day: "2026-11-02" as IsoDate, startTime: "07:00", title: base.title, sport: base.sport, script: base.script, ...(base.durationSeconds === undefined ? {} : { durationSeconds: base.durationSeconds }), source: "intervals", externalId: "9001", sync: "needs-send" });
    if (!moved.ok) throw new Error(moved.error);
    await putRecord(test.runtime.data.ctx, { collection: "planned_workouts", id: base.id }, plannedWorkoutToData(moved.value));
    return { test, id: base.id };
  }
  const remote = { id: 9001, category: "WORKOUT", start_date_local: "2026-10-30T07:00:00", type: "Run", name: "Easy run", description: "- 30m Z2", moving_time: 1800 };

  it("shows what would change first, sends nothing until the tap, then sends only the changed field and records it", async () => {
    const { test, id } = await queued();
    const fake = router(({ method }) => (method === "GET" ? json(remote) : json({ ...remote, start_date_local: "2026-11-02T07:00:00" })));
    await openIcuWith("/intervals/send", test, fake);
    expect(await screen.findByText(/Cambia: giorno e ora/)).toBeTruthy();
    expect(fake.calls.map((c) => c.init?.method)).toEqual(["GET"]);
    await userEvent.click(screen.getByRole("button", { name: "Invia 1" }));
    await screen.findByText(/Inviati 1, non inviati 0/);
    const puts = fake.calls.filter((c) => c.init?.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url.pathname).toBe(`/api/v1/athlete/${FAKE_ATHLETE}/events/9001`);
    expect(JSON.parse(String(puts[0]?.init?.body))).toEqual({ start_date_local: "2026-11-02T07:00:00" });
    await waitFor(async () => {
      const row = (await test.store.list("planned_workouts")).find((r) => r.id === id);
      expect(plannedWorkoutFromData(row?.data)).toMatchObject({ ok: true, value: { sync: "in-sync", externalId: "9001", day: "2026-11-02" } });
    });
  });

  it("a refused send leaves the local change as it was and says why", async () => {
    const { test, id } = await queued();
    const fake = router(({ method }) => (method === "GET" ? json(remote) : new Response("", { status: 403 })));
    await openIcuWith("/intervals/send", test, fake);
    await userEvent.click(await screen.findByRole("button", { name: "Invia 1" }));
    expect(await screen.findByText(/Non inviato: intervals.icu non accetta la chiave/)).toBeTruthy();
    const row = (await test.store.list("planned_workouts")).find((r) => r.id === id);
    expect(plannedWorkoutFromData(row?.data)).toMatchObject({ ok: true, value: { sync: "needs-send", day: "2026-11-02" } });
  });

  it("with nothing queued there is nothing to send and nothing is asked", async () => {
    const test = await seededSync();
    const fake = router(() => json({}));
    await openIcuWith("/intervals/send", test, fake);
    expect(await screen.findByText("Niente da inviare")).toBeTruthy();
    expect(fake.calls).toHaveLength(0);
  });
});
