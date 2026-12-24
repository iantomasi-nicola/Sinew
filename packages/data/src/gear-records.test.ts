import { describe, expect, it } from "vitest";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { gearFromData, gearToData, gearUseFromData } from "./gear-records";

const uuid = (n: number): string => `5e1f0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rec = (collection: string, data: unknown) => ({ collection, id: uuid(1), data: data as never, hlc: "000000000000001:000000:dev-a", deleted: false });

describe("gear bridges", () => {
  it("round-trips, ignores unknown fields and refuses bad ones", () => {
    const data = { id: uuid(1), name: "Pegasus", kind: "shoes", sports: ["run"], startMeters: 1000, startSeconds: 0, limitMeters: 700000, since: "2026-01-01", extra: 1 };
    const made = gearFromData(data);
    expect(made.ok).toBe(true);
    if (made.ok) expect(gearFromData(gearToData(made.value))).toEqual(made);
    expect(gearFromData({ ...data, kind: "boat" }).ok).toBe(false);
    expect(gearFromData({ ...data, limitMeters: -5 }).ok).toBe(false);
    expect(gearFromData({ ...data, since: "nope" }).ok).toBe(false);
    expect(gearUseFromData({ id: uuid(2), activityId: "a", gearId: uuid(1) }).ok).toBe(true);
    expect(gearUseFromData({ id: uuid(2), activityId: "", gearId: uuid(1) }).ok).toBe(false);
  });
  it("is part of the app schemas", () => {
    expect(validateRecord(rec("gear_items", { id: uuid(1), name: "X", kind: "bike" }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec("gear_items", { id: uuid(1), name: "", kind: "bike" }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord(rec("gear_uses", { id: uuid(1), activityId: "a", gearId: uuid(3) }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
