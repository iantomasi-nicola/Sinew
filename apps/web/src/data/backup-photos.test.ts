import { describe, expect, it, vi } from "vitest";
import { fetchCloudOnlyPhotos } from "./backup-photos";

const blob = { path: "x", blob: new Blob(["x"]), updatedAt: 1 };

describe("pictures that live only in the cloud, before a full backup (SNW-1022)", () => {
  it("fetches only what this device lacks, counts what arrived and leaves the rest missing", async () => {
    const held = new Set(["photos/a.webp"]);
    const local = { getBlob: vi.fn(async (path: string) => (held.has(path) ? blob : undefined)) };
    const resolve = vi.fn(async ({ path }: { path: string }) => {
      if (path === "photos/gone.webp") return null;
      if (path === "photos/boom.webp") throw new Error("offline");
      held.add(path);
      return `blob:${path}`;
    });
    const release = vi.fn();
    const refs = new Map([
      ["photos/a.webp", 1],
      ["photos/b.webp", 2],
      ["photos/gone.webp", 3],
      ["photos/boom.webp", 4],
    ]);
    expect(await fetchCloudOnlyPhotos(refs, local, { resolve }, release)).toBe(1);
    expect(resolve).toHaveBeenCalledTimes(3);
    expect(resolve).not.toHaveBeenCalledWith({ path: "photos/a.webp", updatedAt: 1 });
    expect(release).toHaveBeenCalledExactlyOnceWith("blob:photos/b.webp");
  });
});
