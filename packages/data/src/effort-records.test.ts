import { describe, expect, it } from "vitest";
import { sessionEffortFromData, sessionEffortToData } from "./effort-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";

const ID = "5e1f0000-0000-4000-8000-000000000001";
const rec = (data: unknown) => ({ collection: "session_efforts", id: ID, data: data as never, hlc: "000000000000001:000000:dev-a", deleted: false });

describe("session effort bridge", () => {
  it("round-trips, ignores unknown fields and refuses what is not a whole number from 1 to 10", () => {
    const made = sessionEffortFromData({ id: ID, rpe: 7, extra: "x" });
    expect(made).toEqual({ ok: true, value: { id: ID, rpe: 7 } });
    if (made.ok) expect(sessionEffortFromData(sessionEffortToData(made.value))).toEqual(made);
    for (const rpe of [0, 11, 6.5, null, "7", undefined]) expect(sessionEffortFromData({ id: ID, rpe }).ok).toBe(false);
  });
  it("is part of the app schemas", () => {
    expect(validateRecord(rec({ id: ID, rpe: 7 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ id: ID, rpe: 0 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
