import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createPersonalRecord, createRecordDismissal, RECORD_KINDS, type PersonalRecord, type RecordKind, type RecordUnit } from "@sinew/domain";
import {
  personalRecordFromData,
  personalRecordToData,
  RECORD_COLLECTION_SCHEMAS,
  recordDismissalFromData,
  recordDismissalToData,
} from "./record-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const UNIT: Readonly<Record<RecordKind, RecordUnit>> = { "max-reps": "reps", "max-load": "kg", "best-time": "s", "longest-hold": "s", "max-distance": "m" };

const record = (patch: Partial<Parameters<typeof createPersonalRecord>[0]> = {}, bare = false): PersonalRecord => {
  const made = createPersonalRecord({ id: uuid(1), kind: "max-reps", subject: "Pull-up", value: 14, unit: "reps", day: "2026-10-20" as never, ...(bare ? {} : { context: "bodyweight", activityId: uuid(2) }), ...patch });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const row = (collection: string, data: unknown) => ({ collection, id: uuid(1), data, hlc: stamp(1), deleted: false });

describe("personal records: round trip through createPersonalRecord", () => {
  it("comes back equal after JSON, with and without the optional fields", () => {
    for (const r of [record(), record({}, true)]) {
      expect(personalRecordFromData(JSON.parse(JSON.stringify(personalRecordToData(r))))).toEqual({ ok: true, value: r });
    }
  });

  it("holds for every kind with its own unit", () => {
    fc.assert(
      fc.property(fc.constantFrom(...RECORD_KINDS), fc.double({ min: 0.001, max: 1e6, noNaN: true }), fc.string({ minLength: 1, maxLength: 30 }).filter((s) => s.trim() !== ""), (kind, value, subject) => {
        const r = record({ kind, unit: UNIT[kind], value, subject });
        expect(personalRecordFromData(JSON.parse(JSON.stringify(personalRecordToData(r))))).toEqual({ ok: true, value: r });
      }),
      { seed: 20261114, numRuns: 100 },
    );
  });

  it("writes no field the domain does not know", () => {
    expect(Object.keys(personalRecordToData(record()) as object).sort()).toEqual(["activityId", "context", "day", "id", "kind", "subject", "unit", "value"]);
  });
});

describe("personal records: hostile data is refused with one line", () => {
  const good = personalRecordToData(record()) as Record<string, unknown>;
  it.each([
    ["an unknown kind", { kind: "max-speed" }],
    ["a unit that does not fit the kind", { unit: "kg" }],
    ["a zero value", { value: 0 }],
    ["a negative value", { value: -3 }],
    ["a value as text", { value: "14" }],
    ["a blank subject", { subject: "  " }],
    ["a day that does not exist", { day: "2026-02-30" }],
    ["an id that is not a uuid", { id: "r1" }],
    ["an activity id that is not a uuid", { activityId: "a1" }],
  ])("%s", (_label, patch) => {
    const read = personalRecordFromData({ ...good, ...patch });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.includes("\n")).toBe(false);
  });

  it("refuses what is not an object and ignores fields of a newer version", () => {
    expect(personalRecordFromData(null).ok).toBe(false);
    expect(personalRecordFromData([]).ok).toBe(false);
    expect(personalRecordFromData({ ...good, future: 1 })).toEqual({ ok: true, value: record() });
  });
});

describe("record dismissals", () => {
  const dismissal = (patch: object = {}) => {
    const made = createRecordDismissal({ id: uuid(1), subject: "Pull-up", kind: "max-reps", value: 13, ...patch });
    if (!made.ok) throw new Error(made.error);
    return made.value;
  };

  it("come back equal after JSON", () => {
    const d = dismissal();
    expect(recordDismissalFromData(JSON.parse(JSON.stringify(recordDismissalToData(d))))).toEqual({ ok: true, value: d });
  });

  it.each([
    ["an unknown kind", { kind: "max-speed" }],
    ["a zero value", { value: 0 }],
    ["a blank subject", { subject: "" }],
    ["an id that is not a uuid", { id: "d1" }],
  ])("refuse %s", (_label, patch) => {
    const read = recordDismissalFromData({ ...(recordDismissalToData(dismissal()) as object), ...patch });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.includes("\n")).toBe(false);
  });
});

describe("the collections", () => {
  it("are registered as personal_records and record_dismissals and reach the gate of the store", () => {
    expect(Object.keys(RECORD_COLLECTION_SCHEMAS).sort()).toEqual(["personal_records", "record_dismissals"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toEqual(expect.arrayContaining(["personal_records", "record_dismissals"]));
    expect(validateRecord(row("personal_records", personalRecordToData(record())), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(row("record_dismissals", recordDismissalToData({ id: uuid(1), subject: "Pull-up", kind: "max-reps", value: 13 })), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    const bad = validateRecord(row("personal_records", { ...(personalRecordToData(record()) as object), value: 0 }), ALL_DOMAIN_COLLECTION_SCHEMAS);
    expect(bad.ok).toBe(false);
  });
});
