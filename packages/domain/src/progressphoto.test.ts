import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { MAX_PHOTO_BYTES } from "./food";
import { createProgressPhoto } from "./progressphoto";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const base = { id: "a", day: day("2026-10-01"), view: "front", path: "progress/a.webp", bytes: 1000, updatedAt: 1 } as const;
const make = (patch: Record<string, unknown>) => createProgressPhoto({ ...base, ...patch } as never);

describe("createProgressPhoto", () => {
  it("keeps the description and freezes it", () => {
    const made = make({});
    expect(made).toEqual({ ok: true, value: base });
    expect(Object.isFrozen(made.ok && made.value)).toBe(true);
  });

  it("rejects what is not a progress photo", () => {
    expect(make({ id: " " })).toEqual({ ok: false, error: "invalid-id" });
    expect(make({ day: "2026-02-30" })).toEqual({ ok: false, error: "invalid-day" });
    expect(make({ view: "top" })).toEqual({ ok: false, error: "invalid-view" });
    for (const path of ["food/a.webp", "progress/../a.webp", "/progress/a.webp", "progress/", "progress"]) expect(make({ path })).toEqual({ ok: false, error: "invalid-photo" });
    for (const bytes of [0, -1, 1.5, MAX_PHOTO_BYTES + 1, Number.NaN]) expect(make({ bytes })).toEqual({ ok: false, error: "invalid-photo" });
    expect(make({ updatedAt: -1 })).toEqual({ ok: false, error: "invalid-photo" });
    expect(make({ bytes: MAX_PHOTO_BYTES }).ok).toBe(true);
  });
});
