import { describe, expect, it } from "vitest";
import { classifyFailure, REMOVE_GRACE_MS, SIGNED_URL_SECONDS } from "./service";
import { PHOTO_UID, testPhotos, thumb } from "./test-support";

const ref = { path: "food-1.webp", updatedAt: 1_800_000_000_000 };

describe("classifyFailure", () => {
  it("tells a lost connection from a refusal the service will repeat", () => {
    expect(classifyFailure({ message: "Failed to fetch" })).toBe("offline");
    expect(classifyFailure({ message: "x", status: 413 })).toBe("too-big");
    expect(classifyFailure({ message: "x", statusCode: "415" })).toBe("bad-type");
    expect(classifyFailure({ message: "x", status: 403 })).toBe("denied");
    expect(classifyFailure({ message: "x", status: 500 })).toBe("unknown");
    // The real service answers HTTP 400 and says what happened in the body.
    expect(classifyFailure({ message: "x", status: 400, statusCode: "413" })).toBe("too-big");
    expect(classifyFailure({ message: "x", status: 400, statusCode: "403" })).toBe("denied");
    expect(classifyFailure({ message: "x", status: 503, statusCode: "SlowDown" })).toBe("unknown");
  });
});

describe("photo service: upload queue", () => {
  it("keeps the thumbnail, uploads it into the account's folder with upsert and its type, then has nothing pending", async () => {
    const t = testPhotos();
    await t.service.stage(ref, thumb(3_000));
    await t.service.flush();
    expect(t.storage.buckets.every((b) => b === "food-photos")).toBe(true);
    expect(t.storage.calls).toEqual([`upload:${PHOTO_UID}/food-1.webp`]);
    expect(t.storage.objects.get(`${PHOTO_UID}/food-1.webp`)?.contentType).toBe("image/webp");
    expect(t.service.status()).toMatchObject({ pending: 0, signedIn: true, rejected: [] });
  });

  it("waits while offline and while signed out, and sends later without losing the thumbnail", async () => {
    const t = testPhotos({ signedIn: false });
    await t.service.stage(ref, thumb());
    await t.service.flush();
    expect(t.storage.calls).toEqual([]);
    expect(t.service.status().pending).toBe(1);

    t.signedIn = true;
    t.storage.failNext = [{ message: "Failed to fetch" }];
    await t.service.flush();
    expect(t.service.status().pending).toBe(1);
    expect(t.storage.objects.size).toBe(0);

    await t.service.flush();
    expect(t.storage.objects.has(`${PHOTO_UID}/food-1.webp`)).toBe(true);
    expect(t.service.status().pending).toBe(0);
  });

  it("backs off after an unexplained server error instead of hammering, then tries again", async () => {
    const t = testPhotos();
    t.storage.failNext = [{ message: "boom", status: 500 }];
    await t.service.stage(ref, thumb());
    await t.service.flush();
    expect(t.storage.calls).toHaveLength(1);
    await t.service.flush();
    expect(t.storage.calls).toHaveLength(1);
    t.clock.now += 31_000;
    await t.service.flush();
    expect(t.storage.calls).toHaveLength(2);
    expect(t.service.status().pending).toBe(0);
  });

  it("drops a refusal that retrying cannot fix, reports it, and keeps showing the local picture", async () => {
    const t = testPhotos();
    t.storage.failNext = [{ message: "Payload too large", status: 413 }];
    await t.service.stage(ref, thumb());
    await t.service.flush();
    expect(t.service.status()).toMatchObject({ pending: 0, signedIn: true, rejected: [{ path: "food-1.webp", reason: "too-big" }] });
    await expect(t.service.resolve(ref)).resolves.toMatch(/^blob:test\//);
    expect(t.storage.calls.some((c) => c.startsWith("sign:"))).toBe(false);
  });

  it("replacing a photo sends only the newest one", async () => {
    const t = testPhotos({ signedIn: false });
    await t.service.stage(ref, thumb(1_000));
    await t.service.stage({ ...ref, updatedAt: ref.updatedAt + 5 }, thumb(2_000));
    t.signedIn = true;
    await t.service.flush();
    expect(t.storage.calls).toEqual([`upload:${PHOTO_UID}/food-1.webp`]);
    expect(t.storage.objects.get(`${PHOTO_UID}/food-1.webp`)?.blob.size).toBe(2_000);
  });
});

describe("photo service: removal", () => {
  it("removes the object only after the grace period, so an undo can still save it", async () => {
    const t = testPhotos();
    await t.service.stage(ref, thumb());
    await t.service.flush();
    await t.service.discard(ref.path);
    await t.service.flush();
    expect(t.storage.objects.size).toBe(1);

    t.clock.now += REMOVE_GRACE_MS + 1;
    await t.service.flush();
    expect(t.storage.objects.size).toBe(0);
    expect(t.storage.calls.at(-1)).toBe(`remove:${PHOTO_UID}/food-1.webp`);
    expect(t.service.status().pending).toBe(0);
  });

  it("an undo cancels a removal that has not run, leaving the object and the local copy as they were", async () => {
    const t = testPhotos();
    await t.service.stage(ref, thumb());
    await t.service.flush();
    await t.service.discard(ref.path);
    await t.service.cancelDiscard(ref.path);
    t.clock.now += REMOVE_GRACE_MS + 1;
    await t.service.flush();
    expect(t.storage.objects.size).toBe(1);
    expect(t.service.status().pending).toBe(0);
    await expect(t.service.resolve(ref)).resolves.toMatch(/^blob:test\//);
  });

  it("removing an object that is already gone is a success, not a stuck job", async () => {
    const t = testPhotos();
    await t.service.discard("never-uploaded.webp");
    t.clock.now += REMOVE_GRACE_MS + 1;
    await t.service.flush();
    expect(t.service.status().pending).toBe(0);
  });
});

describe("photo service: showing a picture", () => {
  it("uses the copy on this device without asking the cloud", async () => {
    const t = testPhotos();
    await t.service.stage(ref, thumb(777));
    await t.service.flush();
    await expect(t.service.resolve(ref)).resolves.toBe("blob:test/777-image/webp");
    expect(t.storage.calls.filter((c) => c.startsWith("sign:"))).toEqual([]);
  });

  it("fetches a picture that only the cloud has through a short-lived address, then keeps it", async () => {
    const t = testPhotos();
    t.storage.objects.set(`${PHOTO_UID}/other.webp`, { blob: thumb(555), contentType: "image/webp" });
    const other = { path: "other.webp", updatedAt: 1 };
    await expect(t.service.resolve(other)).resolves.toBe("blob:test/555-image/webp");
    expect(t.downloads).toEqual([`https://storage.example.test/signed/${PHOTO_UID}/other.webp`]);
    expect(SIGNED_URL_SECONDS).toBeLessThanOrEqual(300);
    // Second time: from the device.
    t.storage.objects.clear();
    await expect(t.service.resolve({ path: "other.webp", updatedAt: 1 })).resolves.toBe("blob:test/555-image/webp");
    expect(t.downloads).toHaveLength(1);
  });

  it("fetches again when another device has replaced the picture", async () => {
    const t = testPhotos();
    t.storage.objects.set(`${PHOTO_UID}/p.webp`, { blob: thumb(100), contentType: "image/webp" });
    await t.service.resolve({ path: "p.webp", updatedAt: 1 });
    t.storage.objects.set(`${PHOTO_UID}/p.webp`, { blob: thumb(200), contentType: "image/webp" });
    await expect(t.service.resolve({ path: "p.webp", updatedAt: 2 })).resolves.toBe("blob:test/200-image/webp");
  });

  it("answers null, never an error, when signed out or when the object is missing", async () => {
    const t = testPhotos({ signedIn: false });
    await expect(t.service.resolve({ path: "x.webp", updatedAt: 1 })).resolves.toBeNull();
    t.signedIn = true;
    await expect(t.service.resolve({ path: "x.webp", updatedAt: 1 })).resolves.toBeNull();
  });
});

describe("photo service: one request per picture (SNW-2705)", () => {
  it("does not ask the cloud twice when the screen fetches a picture while the background comparison is about to", async () => {
    const other = { path: "twice.webp", updatedAt: 1 };
    let screen: Promise<string | null> = Promise.resolve(null);
    // The comparison has seen the picture missing and waits for the permission to fetch ahead; meanwhile the screen gets it.
    const t: ReturnType<typeof testPhotos> = testPhotos({
      references: async () => new Map([[other.path, other.updatedAt]]),
      mayFetchAhead: async () => {
        screen = t.service.resolve(other);
        await screen;
        return true;
      },
    });
    t.storage.objects.set(`${PHOTO_UID}/${other.path}`, { blob: thumb(321), contentType: "image/webp" });
    await t.service.sync();
    await screen;
    expect(t.storage.calls.filter((c) => c.startsWith("sign:"))).toEqual([`sign:${PHOTO_UID}/${other.path}`]);
    expect(t.downloads).toHaveLength(1);
  });
});

describe("photo service: free space", () => {
  it("removes only the local copies the cloud already holds", async () => {
    const t = testPhotos();
    await t.service.stage(ref, thumb(3_000));
    await t.service.flush();
    t.signedIn = false;
    await t.service.stage({ path: "food-2.webp", updatedAt: ref.updatedAt }, thumb(1_000));
    t.signedIn = true;
    // food-2 is still waiting for the cloud: it is the only copy and stays.
    const freed = await t.service.freeCache();
    expect(freed).toEqual({ count: 1, bytes: 3_000 });
    expect(await t.service.freeCache()).toEqual({ count: 0, bytes: 0 });
  });

  it("does nothing while signed out: the device holds the only copy", async () => {
    const t = testPhotos({ signedIn: false });
    await t.service.stage(ref, thumb(3_000));
    expect(await t.service.freeCache()).toEqual({ count: 0, bytes: 0 });
  });

  it("keeps a picture the cloud refused for good", async () => {
    const t = testPhotos();
    t.storage.failNext = [{ message: "x", status: 413 }];
    await t.service.stage(ref, thumb(3_000));
    await t.service.flush();
    expect(t.service.status().rejected).toHaveLength(1);
    expect(await t.service.freeCache()).toEqual({ count: 0, bytes: 0 });
  });
});

describe("photo service: the cache has a limit (SNW-554)", () => {
  const at = (n: number) => ({ path: `food-${String(n)}.webp`, updatedAt: ref.updatedAt });

  it("drops the least recently used copies the cloud holds once the device is over the limit, and keeps what waits to be sent", async () => {
    const t = testPhotos({ cacheLimitBytes: 7_000 });
    for (const n of [1, 2, 3]) {
      t.clock.now += 1_000;
      await t.service.stage(at(n), thumb(3_000, "image/webp", n));
      await t.service.flush();
    }
    // The cloud knows all three by now; food-1 is shown again two hours later, so food-2 is the least recently used.
    await t.service.sync();
    t.clock.now += 2 * 60 * 60 * 1000;
    await t.service.resolve(at(1));
    t.signedIn = false;
    await t.service.stage(at(4), thumb(3_000, "image/webp", 4));
    t.signedIn = true;
    await t.service.sync();
    const left = await t.local.paths();
    expect(left).not.toContain("food-2.webp");
    expect(left).toContain("food-1.webp");
    // food-4 waits to be sent: it is the only copy, so it stays even though the device is over the limit.
    expect(left).toContain("food-4.webp");
    expect((await t.local.blobSizes()).reduce((sum, e) => sum + e.size, 0)).toBeLessThanOrEqual(9_000);
  });

  it("does not touch the cache while it is under the limit", async () => {
    const t = testPhotos({ cacheLimitBytes: 100_000 });
    await t.service.stage(at(1), thumb(3_000));
    await t.service.flush();
    await t.service.sync();
    expect(await t.local.paths()).toEqual(["food-1.webp"]);
  });
});
