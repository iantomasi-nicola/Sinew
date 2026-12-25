/* eslint-disable @typescript-eslint/no-explicit-any -- these tests rewrite files of an unknown shape on purpose, the way a hostile author would */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { putRecord } from "./context";
import { exportFullBackup, FULL_BACKUP_FORMAT, imageRefs, inspectFullBackup, MAX_FULL_BACKUP_IMAGES, previewFullBackup, restoreFullBackup, sniffImage, type ImageBytes, type ImageStorePort } from "./full-backup";
import { createMemoryStore } from "./memory-store";
import { makeContext, uuid } from "./test-support/fixtures";

/** Synthetic pictures: the first bytes of a real WebP / JPEG and filler. Nothing here comes from a real photo. */
const webp = (fill: number, length = 40): Uint8Array => Uint8Array.from({ length }, (_, i) => (i < 4 ? "RIFF".charCodeAt(i) : i >= 8 && i < 12 ? "WEBP".charCodeAt(i - 8) : fill));
const jpeg = (fill: number, length = 30): Uint8Array => Uint8Array.from({ length }, (_, i) => (i === 0 ? 0xff : i === 1 ? 0xd8 : i === 2 ? 0xff : fill));

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const FOOD_PATH = `${uuid(1)}.webp`;
const PROGRESS_PATH = `progress/${uuid(2)}.jpg`;

function memoryImages(initial: readonly ImageBytes[] = []): ImageStorePort & { readonly all: () => readonly ImageBytes[] } {
  const map = new Map(initial.map((image) => [image.path, image]));
  return { get: async (path) => map.get(path), put: async (image) => void map.set(image.path, image), all: () => [...map.values()] };
}

async function seeded(options: { photos?: boolean } = {}) {
  const store = createMemoryStore();
  const ctx = makeContext(store);
  await putRecord(ctx, { collection: "foods", id: uuid(1) }, { name: "Synthetic oats", photo: { source: "own", path: FOOD_PATH, bytes: 40, updatedAt: 1_000 } });
  await putRecord(ctx, { collection: "foods", id: uuid(3) }, { name: "Remote photo", photo: { source: "open-food-facts", url: "https://images.openfoodfacts.org/x.jpg" } });
  await putRecord(ctx, { collection: "progress_photos", id: uuid(2) }, { day: "2026-11-01", view: "front", path: PROGRESS_PATH, bytes: 30, updatedAt: 2_000 });
  const images = memoryImages(options.photos === false ? [] : [
    { path: FOOD_PATH, mime: "image/webp", bytes: webp(7), updatedAt: 1_000 },
    { path: PROGRESS_PATH, mime: "image/jpeg", bytes: jpeg(9), updatedAt: 2_000 },
  ]);
  return { store, ctx, images };
}

/** Rewrite a produced file the way an attacker or a bad disk would. */
const edit = (text: string, change: (file: Record<string, any>) => void): string => {
  const file = JSON.parse(text) as Record<string, any>;
  change(file);
  return JSON.stringify(file);
};

describe("which pictures the records point to", () => {
  it("takes own food photos and progress photos, skips remote photos, tombstones and unsafe paths", () => {
    const row = (collection: string, data: unknown, deleted = false) => ({ collection, data, deleted });
    expect(
      imageRefs([
        row("foods", { photo: { source: "own", path: "a.webp", updatedAt: 1 } }),
        row("foods", { photo: { source: "own", path: "gone.webp", updatedAt: 1 } }, true),
        row("foods", { photo: { source: "open-food-facts", url: "https://x" } }),
        row("foods", { photo: { source: "own", path: "../etc/passwd", updatedAt: 1 } }),
        row("progress_photos", { path: "progress/b.jpg", updatedAt: 2 }),
        row("weights", { path: "c.webp", updatedAt: 3 }),
      ]),
    ).toEqual([
      { path: "a.webp", updatedAt: 1 },
      { path: "progress/b.jpg", updatedAt: 2 },
    ]);
  });

  it("recognises WebP and JPEG by their bytes and nothing else", () => {
    expect(sniffImage(webp(1))).toBe("image/webp");
    expect(sniffImage(jpeg(1))).toBe("image/jpeg");
    expect(sniffImage(Uint8Array.from([1, 2, 3, 4]))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe("full backup: round trip", () => {
  it("exports the records and the pictures, and a replace on an empty device brings both back identical", async () => {
    const source = await seeded();
    const exported = await exportFullBackup(source.ctx, source.images);
    expect(exported).toMatchObject({ images: 2, missing: 0, imageBytes: 70, records: 3 });

    const target = { ctx: makeContext(createMemoryStore({}), { node: "dev-b" }), images: memoryImages() };
    const preview = await previewFullBackup(target.ctx, exported.text);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.value).toMatchObject({ records: 3, refused: [], imageBytes: 70 });
    // Previewing writes nothing.
    expect(await target.ctx.store.allRecords()).toEqual([]);
    expect(target.images.all()).toEqual([]);

    const restored = await restoreFullBackup(target.ctx, preview.value, target.images, "replace");
    expect(restored.ok && restored.value.images).toEqual({ added: 2, kept: 0, refused: 0 });
    expect((await target.ctx.store.allRecords()).map((r) => r.id).sort()).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect([...target.images.all()].sort((a, b) => (a.path < b.path ? -1 : 1))).toEqual([
      { path: FOOD_PATH, mime: "image/webp", bytes: webp(7), updatedAt: 1_000 },
      { path: PROGRESS_PATH, mime: "image/jpeg", bytes: jpeg(9), updatedAt: 2_000 },
    ]);
  });

  it("inspecting a file writes nothing, not even the quarantine, whether the file is sound or not", async () => {
    const source = await seeded();
    const { text } = await exportFullBackup(source.ctx, source.images);
    const before = (await source.ctx.store.listQuarantine()).length;
    expect((await inspectFullBackup(text)).ok).toBe(true);
    expect(await inspectFullBackup(text.replace("sinew-full-backup", "other"))).toMatchObject({ ok: false, error: { code: "invalid-structure" } });
    expect((await source.ctx.store.listQuarantine()).length).toBe(before);
  });

  it("counts the pictures this device does not hold instead of failing, and the file stays valid", async () => {
    const source = await seeded({ photos: false });
    const exported = await exportFullBackup(source.ctx, source.images);
    expect(exported).toMatchObject({ images: 0, missing: 2 });
    expect((await previewFullBackup(source.ctx, exported.text)).ok).toBe(true);
  });

  it("the ordinary backup is unchanged: no picture, no base64 in it", async () => {
    const source = await seeded();
    const { exportBackup } = await import("./backup");
    const text = await exportBackup(source.ctx);
    expect(text).not.toContain("base64");
    expect(text).not.toContain(b64(webp(7)));
  });

  it("a merge never overwrites a newer picture on the device, and says how many it kept", async () => {
    const source = await seeded();
    const exported = await exportFullBackup(source.ctx, source.images);
    const newerLocal: ImageBytes = { path: FOOD_PATH, mime: "image/webp", bytes: webp(99), updatedAt: 5_000 };
    const target = { ctx: makeContext(createMemoryStore(), { node: "dev-b" }), images: memoryImages([newerLocal]) };
    const preview = await previewFullBackup(target.ctx, exported.text);
    if (!preview.ok) throw new Error("preview failed");
    const merged = await restoreFullBackup(target.ctx, preview.value, target.images, "merge");
    expect(merged.ok && merged.value.images).toEqual({ added: 1, kept: 1, refused: 0 });
    expect(await target.images.get(FOOD_PATH)).toEqual(newerLocal);
  });

  it("an older picture on the device is replaced by the file's newer one", async () => {
    const source = await seeded();
    const exported = await exportFullBackup(source.ctx, source.images);
    const target = { ctx: makeContext(createMemoryStore(), { node: "dev-b" }), images: memoryImages([{ path: FOOD_PATH, mime: "image/webp", bytes: webp(1), updatedAt: 10 }]) };
    const preview = await previewFullBackup(target.ctx, exported.text);
    if (!preview.ok) throw new Error("preview failed");
    await restoreFullBackup(target.ctx, preview.value, target.images, "merge");
    expect((await target.images.get(FOOD_PATH))?.bytes).toEqual(webp(7));
  });
});

describe("full backup: damaged and hostile files", () => {
  async function exportedText(): Promise<string> {
    const source = await seeded();
    return (await exportFullBackup(source.ctx, source.images)).text;
  }
  const fresh = () => makeContext(createMemoryStore(), { node: "dev-b" });

  it("a picture whose bytes were altered is refused alone; the records and the other picture still come back", async () => {
    const text = await exportedText();
    const ctx = fresh();
    const tampered = edit(text, (file) => {
      const bytes = unb64(file["images"][0].data);
      bytes[20] = bytes[20] === 1 ? 2 : 1;
      file["images"][0].data = b64(bytes);
    });
    const preview = await previewFullBackup(ctx, tampered);
    expect(preview.ok && preview.value.refused).toEqual([{ label: FOOD_PATH, code: "hash-mismatch" }]);
    if (!preview.ok) return;
    expect(preview.value.images).toHaveLength(1);
    const images = memoryImages();
    const restored = await restoreFullBackup(ctx, preview.value, images, "replace");
    expect(restored.ok && restored.value.images).toEqual({ added: 1, kept: 0, refused: 1 });
    const held = await ctx.store.listQuarantine();
    expect(held).toHaveLength(1);
    expect(held[0]?.payload).toEqual({ kind: "image", path: FOOD_PATH, code: "hash-mismatch" });
  });

  it.each<[string, (file: Record<string, any>) => void, string]>([
    ["a path that climbs out of the folder", (f) => void (f["images"][0].path = "../../etc/passwd"), "checksum-mismatch"],
    ["a changed list of pictures", (f) => void f["images"].pop(), "checksum-mismatch"],
    ["a changed declared hash", (f) => void (f["images"][0].sha256 = "0".repeat(64)), "checksum-mismatch"],
    ["records altered after export", (f) => void (f["archive"].records[0].data = { name: "changed" }), "checksum-mismatch"],
    ["a different format", (f) => void (f["format"] = "other"), "invalid-structure"],
    ["a version this app does not read", (f) => void (f["version"] = 2), "unsupported-version"],
    ["no manifest", (f) => void delete f["manifest"], "invalid-structure"],
    ["more pictures than allowed", (f) => void (f["images"] = Array.from({ length: MAX_FULL_BACKUP_IMAGES + 1 }, () => null)), "invalid-structure"],
  ])("%s refuses the whole file, and the quarantine holds its size only", async (_name, change, code) => {
    const ctx = fresh();
    const result = await previewFullBackup(ctx, edit(await exportedText(), change));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(code);
    const held = await ctx.store.listQuarantine();
    expect(held).toHaveLength(1);
    expect(held[0]?.id).toBe(result.error.quarantineId);
    expect(held[0]?.payload).toMatchObject({ kind: FULL_BACKUP_FORMAT });
    expect(JSON.stringify(held[0]?.payload)).not.toContain("data");
  });

  it("text that is not JSON, and a JSON that is not a backup, are refused and noted", async () => {
    const ctx = fresh();
    expect((await previewFullBackup(ctx, "{nope")).ok).toBe(false);
    expect((await previewFullBackup(ctx, "[1,2]")).ok).toBe(false);
    expect((await previewFullBackup(ctx, "null")).ok).toBe(false);
    expect(await ctx.store.listQuarantine()).toHaveLength(3);
  });
});

describe("full backup: a hostile author who recomputes the manifest still cannot get a bad picture in", () => {
  const fresh = () => makeContext(createMemoryStore(), { node: "dev-b" });

  async function sealed(change: (images: Record<string, any>[]) => void): Promise<string> {
    const { sha256Hex } = await import("./hash");
    const { canonicalJson } = await import("./json");
    const source = await seeded();
    const file = JSON.parse((await exportFullBackup(source.ctx, source.images)).text) as Record<string, any>;
    change(file["images"]);
    const described = file["images"].map((entry: Record<string, any>) => {
      if (typeof entry !== "object" || entry === null) return entry;
      return Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "data"));
    });
    file["manifest"] = `sha256:${await sha256Hex(canonicalJson({ archive: file["archive"].checksum, images: described }))}`;
    return JSON.stringify(file);
  }

  it.each<[string, (images: Record<string, any>[]) => void, string]>([
    ["an unsafe path", (i) => void (i[0]!.path = "../../x.webp"), "invalid-path"],
    ["a path with a leading slash", (i) => void (i[0]!.path = "/abs.webp"), "invalid-path"],
    ["not base64", (i) => void (i[0]!.data = "***not base64***"), "bad-encoding"],
    ["a size that does not match the bytes", (i) => void (i[0]!.bytes = 41), "wrong-size"],
    ["bytes that are not an image", (i) => void (i[0]!.data = btoa("not an image at all, just text"), (i[0]!.bytes = 30), (i[0]!.sha256 = "0".repeat(64))), "unknown-format"],
    ["a JPEG declared as WebP", (i) => void (i[1]!.mime = "image/webp"), "format-mismatch"],
    ["a duplicated path", (i) => void (i[1]!.path = i[0]!.path), "duplicate"],
    ["an entry that is not an object", (i) => void (i[0] = 5 as never), "invalid-entry"],
    ["a picture above 256 KB", (i) => void (i[0]!.bytes = 262_145), "invalid-entry"],
  ])("%s: that picture is refused, the rest is kept", async (_name, change, code) => {
    const ctx = fresh();
    const result = await previewFullBackup(ctx, await sealed(change));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.refused).toHaveLength(1);
    expect(result.value.refused[0]?.code).toBe(code);
    expect(result.value.images).toHaveLength(1);
    expect(result.value.refused[0]?.label).not.toContain("..");
  });
});

describe("full backup: property tests", () => {
  it("never throws on any text, and every refusal is in the quarantine with no picture bytes", async () => {
    const source = await seeded();
    const good = (await exportFullBackup(source.ctx, source.images)).text;
    const bytesAsBase64 = b64(webp(7));
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), fc.json().map((j) => j), fc.nat({ max: good.length }).chain((cut) => fc.tuple(fc.constant(cut), fc.string({ maxLength: 8 })).map(([at, junk]) => good.slice(0, at) + junk + good.slice(at + 3)))), async (text) => {
        const ctx = makeContext(createMemoryStore(), { node: "dev-b" });
        const result = await previewFullBackup(ctx, text);
        if (!result.ok) {
          const held = await ctx.store.listQuarantine();
          expect(held.map((h) => h.id)).toContain(result.error.quarantineId);
          expect(JSON.stringify(held)).not.toContain(bytesAsBase64);
        } else {
          for (const image of result.value.images) expect(sniffImage(image.bytes)).toBe(image.mime);
        }
      }),
      { numRuns: 150 },
    );
  });

  it("a random byte flip anywhere in a good file is either caught (file or picture) or harmless to the records", async () => {
    const source = await seeded();
    const good = (await exportFullBackup(source.ctx, source.images)).text;
    await fc.assert(
      fc.asyncProperty(fc.nat({ max: good.length - 1 }), fc.integer({ min: 32, max: 126 }), async (at, code) => {
        const flipped = good.slice(0, at) + String.fromCharCode(code) + good.slice(at + 1);
        const ctx = makeContext(createMemoryStore(), { node: "dev-b" });
        const result = await previewFullBackup(ctx, flipped);
        if (flipped === good) expect(result.ok).toBe(true);
        else if (result.ok) {
          // Accepted: only when the change landed where it cannot matter; whatever pictures came through are exactly the originals.
          for (const image of result.value.images) {
            const original = [webp(7), jpeg(9)].find((o) => o.length === image.bytes.length && o.every((b, i) => b === image.bytes[i]));
            expect(original).toBeDefined();
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
