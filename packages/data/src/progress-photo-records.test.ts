import { describe, expect, it } from "vitest";
import { progressPhotoFromData, progressPhotoToData } from "./progress-photo-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp } from "./test-support/fixtures";

const ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const data = { id: ID, day: "2026-10-01", view: "side", path: `progress/${ID}.webp`, bytes: 4000, updatedAt: 1_700_000_000_000 };

describe("progress photo bridge", () => {
  it("round-trips a description", () => {
    const read = progressPhotoFromData(data);
    expect(read.ok && progressPhotoToData(read.value)).toEqual(data);
  });

  it("refuses what the domain refuses, with a one-line reason", () => {
    for (const patch of [{ day: "2026-02-30" }, { view: "top" }, { path: "../x" }, { path: "food/x.webp" }, { bytes: 0 }, { bytes: 999_999 }, { updatedAt: -1 }]) {
      expect(progressPhotoFromData({ ...data, ...patch }).ok).toBe(false);
    }
  });

  it("is a collection of the store: a record with a bad description is refused", () => {
    const row = (d: unknown) => ({ collection: "progress_photos", id: ID, data: d, hlc: stamp(1), deleted: false });
    expect(validateRecord(row(data), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(row({ ...data, bytes: 0 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
