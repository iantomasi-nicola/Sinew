import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createIdbPhotoLocal, createMemoryPhotoLocal, type PhotoLocal } from "./local";

const blob = (n: number): Blob => new Blob([new Uint8Array(n)], { type: "image/webp" });

describe.each<[string, () => PhotoLocal]>([
  ["memory", createMemoryPhotoLocal],
  ["IndexedDB", createIdbPhotoLocal],
])("device storage of photos (%s)", (name, make) => {
  it("keeps a thumbnail and a job per path, replaces them, and forgets them", async () => {
    const local = make();
    expect(await local.getBlob("a.webp")).toBeUndefined();
    await local.putBlob({ path: "a.webp", blob: blob(10), updatedAt: 1 });
    await local.putBlob({ path: "a.webp", blob: blob(20), updatedAt: 2 });
    const kept = await local.getBlob("a.webp");
    expect(kept?.updatedAt).toBe(2);
    expect(await local.paths()).toEqual(["a.webp"]);
    // jsdom's Blob does not survive fake-indexeddb's structured clone; a real browser stores it (the e2e test checks that).
    if (name === "memory") expect(kept?.blob.size).toBe(20);

    await local.putJob({ path: "a.webp", kind: "upload", notBefore: 0, attempts: 0 });
    await local.putJob({ path: "a.webp", kind: "remove", notBefore: 5, attempts: 1 });
    expect(await local.jobs()).toEqual([{ path: "a.webp", kind: "remove", notBefore: 5, attempts: 1 }]);

    await local.deleteJob("a.webp");
    await local.deleteBlob("a.webp");
    expect(await local.jobs()).toEqual([]);
    expect(await local.getBlob("a.webp")).toBeUndefined();

    await local.putBlob({ path: "b.webp", blob: blob(10), updatedAt: 1 });
    await local.putJob({ path: "b.webp", kind: "upload", notBefore: 0, attempts: 0 });
    await local.eraseAll();
    expect(await local.jobs()).toEqual([]);
    expect(await local.getBlob("b.webp")).toBeUndefined();
  });
});
