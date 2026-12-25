import { beforeEach, describe, expect, it } from "vitest";
import { legacyTestId } from "../../runtests/data";
import { createTestRuntime } from "../../../test-support/runtime";
import { migrateLastTest } from "./legacy-test";
import { readSettings } from "./settings";

beforeEach(() => localStorage.clear());
const keep = (value: Record<string, unknown>): void => localStorage.setItem("sinew.reminders", JSON.stringify({ supplements: false, checkin: null, ...value }));
const records = async (test: Awaited<ReturnType<typeof createTestRuntime>>) => (await test.runtime.data.store.list("run_tests")).filter((r) => !r.deleted);

describe("the old «test done on» setting moves into the register without losing the day (SNW-4601)", () => {
  it("writes one test for that day, with no outcome, and drops the old key", async () => {
    const test = await createTestRuntime();
    keep({ runTest: { everyDays: 56, clock: "09:00", since: "2026-10-01" }, lastTest: "2026-10-01" });
    expect(await migrateLastTest(test.runtime)).toBe(true);
    const rows = await records(test);
    expect(rows.map((r) => r.data)).toEqual([{ id: legacyTestId("2026-10-01" as never), day: "2026-10-01", kind: "other" }]);
    expect(JSON.parse(localStorage.getItem("sinew.reminders") ?? "{}")).not.toHaveProperty("lastTest");
    expect(readSettings().runTest).toEqual({ everyDays: 56, clock: "09:00", since: "2026-10-01" });
  });
  it("is a no-op without the old key, and running twice never writes twice", async () => {
    const test = await createTestRuntime();
    keep({});
    expect(await migrateLastTest(test.runtime)).toBe(false);
    keep({ lastTest: "2026-10-01" });
    await migrateLastTest(test.runtime);
    keep({ lastTest: "2026-10-01" });
    await migrateLastTest(test.runtime);
    expect(await records(test)).toHaveLength(1);
  });
  it("keeps the old key when the write fails, so nothing is lost", async () => {
    const test = await createTestRuntime();
    keep({ lastTest: "2026-10-01" });
    const original = test.runtime.data.store.write.bind(test.runtime.data.store);
    test.runtime.data.store.write = () => Promise.reject(new Error("disk full"));
    expect(await migrateLastTest(test.runtime).catch(() => false)).toBe(false);
    test.runtime.data.store.write = original;
    expect(JSON.parse(localStorage.getItem("sinew.reminders") ?? "{}").lastTest).toBe("2026-10-01");
  });
});
