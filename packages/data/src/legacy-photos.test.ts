import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { legacyRecordId } from "./legacy-ids";
import { MAX_LEGACY_PHOTO_CHARS } from "./legacy-photos";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { legacyBackup } from "./test-support/legacy-fixture";

// A 1x1 synthetic picture; the planner never decodes it, only recognises the data URL.
const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

function plan(photos: unknown, bodyPhotos?: unknown): LegacyImportPlan {
  const raw = legacyBackup();
  const body = { ...(raw["body"] as object), photos: bodyPhotos ?? [] };
  const planned = planLegacyImport({ ...raw, body, photos });
  if (!planned.ok) throw new Error(planned.error.reason);
  return planned.value;
}

describe("progress photos in the backup (format to be confirmed: a tolerant reader)", () => {
  it("reads images keyed by day and view, as plain data URLs", () => {
    const p = plan({ "2026-10-01_front": IMG, "2026-10-01-side": PNG, "2026-10-08": IMG });
    expect(p.photos.map((x) => [x.day, x.view])).toEqual([["2026-10-01", "front"], ["2026-10-01", "side"], ["2026-10-08", "other"]]);
    expect(p.photos[0]?.dataUrl).toBe(IMG);
    expect(p.photos[0]?.id).toBe(legacyRecordId("progress_photos", "progress_photos/2026-10-01/front"));
    expect(p.warnings.some((w) => w.path === "photos/2026-10-08")).toBe(true);
    expect(p.skipped.some((s) => s.path.startsWith("photos/"))).toBe(false);
  });

  it("reads objects with the image and the metadata inside, and objects keyed by view", () => {
    const p = plan({
      a1: { data: IMG, d: "2026-09-01", v: "fronte" },
      a2: { dataUrl: PNG, date: "2026-09-01T07:00:00Z", view: "retro" },
      "2026-09-15": { front: IMG, lato: { img: PNG } },
    });
    expect(p.photos.map((x) => `${x.day}/${x.view}`).sort()).toEqual(["2026-09-01/back", "2026-09-01/front", "2026-09-15/front", "2026-09-15/side"]);
  });

  it("completes an image with the metadata of body.photos, and quarantines metadata whose image is only in the cloud", () => {
    const p = plan({ p1: IMG }, [{ id: "p1", d: "2026-08-01", v: "side" }, { id: "p2", d: "2026-08-02", v: "front" }, "junk"]);
    expect(p.photos.map((x) => `${x.day}/${x.view}`)).toEqual(["2026-08-01/side"]);
    const cloud = p.quarantine.find((q) => q.path === "body/photos/1");
    expect(cloud?.reason).toMatch(/only in the old cloud bucket/);
    expect(cloud?.payload).toEqual({ day: "2026-08-02", view: "front" });
    expect(p.quarantine.some((q) => q.path === "body/photos/2")).toBe(true);
  });

  it("gives two photos of the same day and view two ids, and the same file the same ids", () => {
    const raw = { x: { data: IMG, d: "2026-09-01", v: "front" }, y: { data: PNG, d: "2026-09-01", v: "front" } };
    const a = plan(raw);
    const b = plan(raw);
    expect(new Set(a.photos.map((x) => x.id)).size).toBe(2);
    expect(a.photos.map((x) => x.id)).toEqual(b.photos.map((x) => x.id));
  });

  it("quarantines what it cannot read, without ever copying the image into the quarantine", () => {
    const huge = `data:image/jpeg;base64,${"A".repeat(MAX_LEGACY_PHOTO_CHARS)}`;
    const p = plan({ "2026-10-01_front": "not an image", nodate: IMG, big: { data: huge, d: "2026-10-02", v: "front" }, "2026-02-30": IMG, n: 5 });
    expect(p.photos).toEqual([]);
    expect(p.quarantine.map((q) => q.path).filter((x) => x.startsWith("photos/")).sort()).toEqual(["photos/2026-02-30", "photos/2026-10-01_front", "photos/big", "photos/n", "photos/nodate"]);
    expect(p.quarantine.some((q) => q.reason.includes("too large"))).toBe(true);
    for (const q of p.quarantine) expect(JSON.stringify(q.payload).includes("base64")).toBe(false);
  });

  it("never throws and never leaks an image on hostile input", () => {
    const value: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
      v: fc.oneof(fc.constant(IMG), fc.string(), fc.integer(), fc.constant(null), fc.array(tie("v"), { maxLength: 3 }), fc.dictionary(fc.constantFrom("data", "d", "v", "id", "front", "__proto__", "2026-10-01", "x"), tie("v"), { maxKeys: 4 })),
    })).v;
    fc.assert(
      fc.property(value, value, (photos, body) => {
        const planned = planLegacyImport({ ...legacyBackup(), photos, body: { photos: body } });
        expect(planned.ok).toBe(true);
        if (planned.ok) for (const q of planned.value.quarantine) expect(JSON.stringify(q.payload).includes(IMG)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
