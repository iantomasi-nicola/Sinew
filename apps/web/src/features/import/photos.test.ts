import { LOCAL_ONLY_COLLECTIONS, createMemoryStore, planLegacyImport, progressPhotoFromData, type LegacyPhotoSource } from "@sinew/data";
import { err, isIsoDate, ok, type IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { testPhotos, thumb } from "../foods/photo/test-support";
import { createTestRuntime } from "../../test-support/runtime";
import { applyPhotos, blobFromDataUrl } from "./photos";

// Synthetic: three bytes, a valid base64 text. Nothing here is a real picture and nothing of a real person.
const URL_OK = "data:image/png;base64,AQID";
const source = (n: number, patch: Partial<LegacyPhotoSource> = {}): LegacyPhotoSource => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  legacyPath: `photos/p${n}`,
  day: DAY,
  view: "front",
  dataUrl: URL_OK,
  ...patch,
});
const DAY: IsoDate = (() => {
  const d = "2026-10-01";
  if (!isIsoDate(d)) throw new Error(d);
  return d;
})();
const small = async () => ok(thumb(1500));

describe("blobFromDataUrl", () => {
  it("decodes base64 and keeps the type; refuses what is not base64", () => {
    const blob = blobFromDataUrl(URL_OK);
    expect(blob?.size).toBe(3);
    expect(blob?.type).toBe("image/png");
    expect(blobFromDataUrl("data:image/png;base64,@@@")).toBeNull();
    expect(blobFromDataUrl("nonsense")).toBeNull();
  });
});

describe("applyPhotos", () => {
  it("keeps a thumbnail on the device and a description record, and nothing else", async () => {
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const photos = testPhotos();
    const out = await applyPhotos(test.runtime.data.ctx, [source(1), source(2, { view: "side" })], { service: photos.service, thumbnail: small });
    expect(out).toEqual({ created: 2, already: 0, deleted: 0, failed: [] });
    const rows = await test.store.list("progress_photos");
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      const read = progressPhotoFromData(r.data);
      expect(read.ok && read.value.path.startsWith("progress/")).toBe(true);
      expect(JSON.stringify(r.data)).not.toContain("base64");
    }
    // The private cloud folder of the account is the same bucket and queue as the photos of foods.
    await photos.service.flush();
    expect([...photos.storage.objects.keys()].every((name) => name.startsWith(`${photos.storage.session.userId}/progress/`))).toBe(true);
    // The two sources give the same picture here: two records, one object.
    expect(photos.storage.objects.size).toBe(1);
  });

  it("is idempotent: a second run creates nothing, and a photo the person deleted stays deleted", async () => {
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const photos = testPhotos();
    const list = [source(1), source(2)];
    await applyPhotos(test.runtime.data.ctx, list, { service: photos.service, thumbnail: small });
    const second = await applyPhotos(test.runtime.data.ctx, list, { service: photos.service, thumbnail: small });
    expect(second).toEqual({ created: 0, already: 2, deleted: 0, failed: [] });
    const { removeRecord } = await import("@sinew/data");
    await removeRecord(test.runtime.data.ctx, { collection: "progress_photos", id: source(1).id });
    const third = await applyPhotos(test.runtime.data.ctx, list, { service: photos.service, thumbnail: small });
    expect(third).toEqual({ created: 0, already: 1, deleted: 1, failed: [] });
  });

  it("reports unreadable and too-big images, quarantines them without the image, and retries them next time", async () => {
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const photos = testPhotos();
    const bad = source(3, { dataUrl: "data:image/png;base64,@@@" });
    const huge = source(4);
    const thumbnail = async (image: Blob) => (image.size === 3 && huge.dataUrl === URL_OK ? err("too-big" as const) : ok(thumb()));
    const first = await applyPhotos(test.runtime.data.ctx, [bad, huge], { service: photos.service, thumbnail });
    expect(first.created).toBe(0);
    expect(first.failed.map((f) => f.reason).sort()).toEqual(["too-big", "unreadable"]);
    const quarantine = await test.store.listQuarantine();
    expect(quarantine).toHaveLength(2);
    expect(JSON.stringify(quarantine)).not.toContain("AQID");
    await applyPhotos(test.runtime.data.ctx, [bad, huge], { service: photos.service, thumbnail });
    expect(await test.store.listQuarantine()).toHaveLength(2);
    const fixed = await applyPhotos(test.runtime.data.ctx, [huge], { service: photos.service, thumbnail: small });
    expect(fixed.created).toBe(1);
  });

  it("a dry run writes nothing and counts what would come; an abort stops between photos", async () => {
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const photos = testPhotos();
    const dry = await applyPhotos(test.runtime.data.ctx, [source(1), source(2)], { service: photos.service, thumbnail: small, dryRun: true });
    expect(dry.created).toBe(2);
    expect(await test.store.list("progress_photos")).toHaveLength(0);
    const controller = new AbortController();
    const seen: number[] = [];
    const out = await applyPhotos(test.runtime.data.ctx, [source(1), source(2), source(3)], {
      service: photos.service,
      thumbnail: small,
      signal: controller.signal,
      onProgress: (done) => {
        seen.push(done);
        if (done === 1) controller.abort();
      },
    });
    expect(out.created).toBe(1);
    expect(seen).toEqual([1]);
  });

  it("a full plan: photos of a synthetic backup flow from the planner to the store", async () => {
    const planned = planLegacyImport({ app: "Engine", version: 3, exported: "2026-10-05T08:00:00Z", photos: { "2026-10-01_front": URL_OK, "2026-10-01_back": URL_OK } });
    if (!planned.ok) throw new Error("readable");
    const test = await createTestRuntime({ store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }) });
    const out = await applyPhotos(test.runtime.data.ctx, planned.value.photos, { service: testPhotos().service, thumbnail: small });
    expect(out.created).toBe(2);
  });
});
