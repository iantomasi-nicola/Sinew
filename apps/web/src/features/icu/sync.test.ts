import { activityToData, putRecord } from "@sinew/data";
import { createActivity, type IsoDate } from "@sinew/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { createFetchIcuClient } from "./client";
import { ACTIVITIES, PLANNED, STEPS, WEIGH_INS } from "./collections";
import { runIcuSync } from "./sync";
import { getIcuStatus, resetIcuStatus, updateIcuState } from "./state";
import { answers, connect, FAKE_KEY, fakeFetch, NOW } from "./test-support";
import type { IcuRead } from "./client";

beforeEach(() => {
  localStorage.clear();
  resetIcuStatus();
});

async function setup(read: () => IcuRead | Response | Error = () => answers(), online = true) {
  const test = await createTestRuntime();
  await connect(test);
  const fake = fakeFetch(read);
  const sync = () => runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: fake.fetch }), now: () => NOW, online: () => online });
  return { test, fake, sync };
}

const live = async (test: TestRuntime, collection: string) => test.store.list(collection);

describe("reading intervals.icu", () => {
  it("does nothing, and asks nothing, without credentials", async () => {
    const test = await createTestRuntime();
    const fake = fakeFetch(() => answers());
    const outcome = await runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: fake.fetch }), now: () => NOW, online: () => true });
    expect(outcome).toEqual({ kind: "skipped", reason: "no-credentials" });
    expect(fake.calls).toHaveLength(0);
  });

  it("the reach into the past is the one chosen (SNW-394): 90 days by default, a year when asked, never a value that is not offered", async () => {
    const oldestOf = (calls: readonly { readonly url: URL }[]): string[] => calls.map((c) => c.url.searchParams.get("oldest") ?? "").filter((v) => v !== "");
    const first = await setup();
    await first.sync();
    expect(oldestOf(first.fake.calls)).toContain("2026-07-30");
    expect(getIcuStatus().state.pastDays).toBe(90);
    resetIcuStatus();
    const second = await setup();
    updateIcuState({ pastDays: 365 });
    await second.sync();
    expect(oldestOf(second.fake.calls)).toContain("2025-10-28");
    localStorage.setItem("sinew.icu.state", JSON.stringify({ ...getIcuStatus().state, pastDays: 7 }));
    resetIcuStatus();
    expect(getIcuStatus().state.pastDays).toBe(90);
  });

  it("offline: no request, the data already saved stays, and the state says offline", async () => {
    const { test, fake, sync } = await setup(() => answers(), false);
    expect(await sync()).toEqual({ kind: "skipped", reason: "offline" });
    expect(fake.calls).toHaveLength(0);
    expect(getIcuStatus().state.lastError).toBe("offline");
    expect(await live(test, ACTIVITIES)).toHaveLength(0);
  });

  it("brings in the planned workout, the activity and the steps; the note, the broken item and the zero steps are accounted for", async () => {
    const { test, sync } = await setup();
    const outcome = await sync();
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;

    expect(await live(test, PLANNED)).toHaveLength(1);
    // Both come from the service here; the next test shows one of them being the echo of a local session.
    const activities = await live(test, ACTIVITIES);
    expect(activities).toHaveLength(2);
    const steps = await live(test, STEPS);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.data).toMatchObject({ day: "2026-10-27", steps: 9000 });

    expect(outcome.summary.read).toEqual({ events: 3, activities: 2, wellness: 2 });
    expect(outcome.summary.written).toEqual({ planned: 1, activities: 2, steps: 1, weighIns: 0, wellness: 1 });
    // The item without an id never reaches the store: it waits in the quarantine with a reason.
    expect(outcome.summary.quarantinedCount).toBe(1);
    const quarantine = await test.store.listQuarantine();
    expect(quarantine).toHaveLength(1);
    expect(quarantine[0]?.source).toBe("remote");
    expect(quarantine[0]?.reason).toContain("events");
    // The note is not a workout and zero steps are «not recorded», both said out loud.
    const reasons = outcome.summary.untranslated.map((u) => u.reason);
    expect(reasons).toContain("not-a-workout");
    expect(reasons).toContain("zero-steps");
    expect(getIcuStatus().state.lastOkAt).toBe(NOW);
  });

  it("a second read of the same answers writes nothing", async () => {
    const { test, sync } = await setup();
    await sync();
    const before = (await test.store.allRecords()).length;
    const again = await sync();
    expect(again.kind === "done" && again.summary.written).toEqual({ planned: 0, activities: 0, steps: 0, weighIns: 0, wellness: 0 });
    expect((await test.store.allRecords()).length).toBe(before);
    // The same broken item is the same quarantine entry, not a second one.
    expect(await test.store.listQuarantine()).toHaveLength(1);
  });

  it("weight comes in only when switched on, and never over a weigh-in already there", async () => {
    const { test, sync } = await setup();
    await sync();
    expect(await live(test, WEIGH_INS)).toHaveLength(0);
    updateIcuState({ importWeight: true });
    await sync();
    const weighIns = await live(test, WEIGH_INS);
    expect(weighIns).toHaveLength(1);
    expect(weighIns[0]?.data).toMatchObject({ day: "2026-10-27", weightKg: 70.5, source: "intervals" });
  });

  it("a session recorded here that comes back from intervals.icu is not counted twice", async () => {
    const { test, sync } = await setup();
    const local = createActivity({ id: "5e55f00d-0000-4000-8000-000000000001", source: "app", sport: "strength", day: "2026-10-26" as IsoDate, durationSeconds: 3600 });
    if (!local.ok) throw new Error(local.error);
    await putRecord(test.runtime.data.ctx, { collection: ACTIVITIES, id: "5e55f00d-0000-4000-8000-000000000001" }, activityToData(local.value));
    const outcome = await sync();
    expect(outcome.kind).toBe("done");
    const sources = (await live(test, ACTIVITIES)).map((r) => (r.data as { source: string }).source).sort();
    // The local session and the Run; the echo of the gym session is left out.
    expect(sources).toEqual(["app", "intervals"]);
    expect(outcome.kind === "done" && outcome.summary.untranslated.some((u) => u.reason === "echo-of-local-session")).toBe(true);
  });

  it("a failed read changes nothing, keeps what was saved, and says why", async () => {
    let fail = false;
    const { test, sync } = await setup(() => (fail ? new TypeError("offline") : answers()));
    await sync();
    const before = JSON.stringify(await test.store.allRecords());
    fail = true;
    expect(await sync()).toEqual({ kind: "failed", error: "network" });
    expect(JSON.stringify(await test.store.allRecords())).toBe(before);
    expect(getIcuStatus().state.lastError).toBe("network");
    expect(getIcuStatus().state.lastOkAt).toBe(NOW);
    expect(getIcuStatus().syncing).toBe(false);
  });

  it("a rejected key is told as such", async () => {
    const { sync } = await setup(() => new Response("", { status: 401 }));
    expect(await sync()).toEqual({ kind: "failed", error: "auth" });
  });

  it("an answer that is not a list is quarantined, not a white page", async () => {
    const { test, sync } = await setup(() => answers({ events: { message: "oops" } }));
    const outcome = await sync();
    expect(outcome.kind).toBe("done");
    expect((await test.store.listQuarantine()).some((q) => q.reason.includes("expected a list"))).toBe(true);
  });

  it("joins a read that is already running instead of starting another", async () => {
    const { fake, sync } = await setup();
    const [a, b] = await Promise.all([sync(), sync()]);
    expect(a).toBe(b);
    expect(fake.calls).toHaveLength(3);
  });

  it("the key and the athlete id never reach a synced record, the outbox, the quarantine or the saved state", async () => {
    const { test, sync } = await setup();
    await sync();
    const everything = JSON.stringify([await test.store.allRecords(), await test.store.outbox(), await test.store.listQuarantine(), localStorage.getItem("sinew.icu.state")]);
    expect(everything).not.toContain(FAKE_KEY);
    expect(everything).not.toContain("i424242");
    expect(Object.values(await test.store.secrets())).toContain(FAKE_KEY);
  });

  it("sends nothing to intervals.icu: every request of a whole read is a GET without a body", async () => {
    const { fake, sync } = await setup();
    await sync();
    expect(fake.calls.length).toBeGreaterThan(0);
    expect(fake.calls.every((c) => c.init?.method === "GET" && c.init.body === undefined)).toBe(true);
  });
});
