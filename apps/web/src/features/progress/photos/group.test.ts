import { createProgressPhoto, type IsoDate, type PhotoView, type ProgressPhoto } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { daysBetween, defaultPair, groupByMonth, readPhotos } from "./group";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

function photo(id: string, day: string, view: PhotoView, updatedAt = 1): ProgressPhoto {
  const made = createProgressPhoto({ id, day: day as IsoDate, view, path: `progress/${id}.webp`, bytes: 100, updatedAt });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe("readPhotos", () => {
  it("orders newest day first and counts what the bridge refuses", () => {
    const data = (p: ProgressPhoto) => ({ id: p.id, day: p.day, view: p.view, path: p.path, bytes: p.bytes, updatedAt: p.updatedAt });
    const records = [
      { collection: "progress_photos", id: A, data: data(photo(A, "2026-09-20", "front")), hlc: "1", deleted: false },
      { collection: "progress_photos", id: B, data: data(photo(B, "2026-10-05", "side")), hlc: "2", deleted: false },
      { collection: "progress_photos", id: C, data: { id: C, day: "nope" }, hlc: "3", deleted: false },
    ];
    const read = readPhotos(records);
    expect(read.photos.map((p) => p.id)).toEqual([B, A]);
    expect(read.rejected).toBe(1);
  });
});

describe("groupByMonth", () => {
  it("groups consecutive photos by calendar month", () => {
    const groups = groupByMonth([photo(A, "2026-10-28", "front"), photo(B, "2026-10-05", "side"), photo(C, "2026-09-20", "front")]);
    expect(groups.map((g) => [g.month, g.photos.length])).toEqual([
      ["2026-10", 2],
      ["2026-09", 1],
    ]);
  });
});

describe("defaultPair", () => {
  it("takes the oldest and the newest of the view with the most photos", () => {
    const pair = defaultPair([photo(A, "2026-10-28", "front"), photo(B, "2026-10-05", "side"), photo(C, "2026-09-20", "front")]);
    expect([pair?.before.id, pair?.after.id]).toEqual([C, A]);
  });
  it("is null with fewer than two photos of one view", () => {
    expect(defaultPair([photo(A, "2026-10-28", "front"), photo(B, "2026-10-05", "side")])).toBeNull();
    expect(defaultPair([])).toBeNull();
  });
});

describe("daysBetween", () => {
  it("counts calendar days across a month and a daylight-saving change", () => {
    expect(daysBetween("2026-09-20" as IsoDate, "2026-10-28" as IsoDate)).toBe(38);
    expect(daysBetween("2026-10-24" as IsoDate, "2026-10-26" as IsoDate)).toBe(2);
  });
});
