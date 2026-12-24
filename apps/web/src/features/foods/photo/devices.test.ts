import { afterEach, describe, expect, it, vi } from "vitest";
import { contentPath } from "./content";
import { createMemoryPhotoLocal } from "./local";
import { FORGET_AFTER_MS, REMOVE_GRACE_MS, type PhotoRef } from "./service";
import { fakeStorage, PHOTO_UID, testPhotos, thumb, type FakeStorage, type TestPhotos } from "./test-support";

/*
  Two devices of one account over one storage. The records are stood in by a map each device reads (`Archive`), and
  `follow` is what the sync of the records does: the other device ends up with the same map.
*/

interface Device {
  readonly photos: TestPhotos;
  readonly refs: Map<string, number>;
}

const clock = { now: 1_800_000_000_000 };
afterEach(() => {
  clock.now = 1_800_000_000_000;
});

function device(storage: FakeStorage, options: { readonly signedIn?: boolean; readonly mayFetchAhead?: () => Promise<boolean> } = {}): Device {
  const refs = new Map<string, number>();
  return { refs, photos: testPhotos({ storage, clock, references: async () => new Map(refs), ...options }) };
}

async function take(on: Device, picture: Blob, folder = "foods"): Promise<PhotoRef> {
  const photo = { path: await contentPath(folder, picture), updatedAt: clock.now };
  await on.photos.service.stage(photo, picture);
  on.refs.set(photo.path, photo.updatedAt);
  return photo;
}

function follow(from: Device, to: Device): void {
  to.refs.clear();
  for (const [path, updatedAt] of from.refs) to.refs.set(path, updatedAt);
}

const names = (storage: FakeStorage): string[] => [...storage.objects.keys()].map((name) => name.slice(PHOTO_UID.length + 1)).sort();
const has = async (on: Device, path: string): Promise<boolean> => (await on.photos.local.getBlob(path)) !== undefined;
const arrived = (on: Device, path: string) => vi.waitFor(async () => expect(await has(on, path)).toBe(true));

/** The minute after which a device that lacks a photo asks again. */
const later = (ms = 61_000): void => void (clock.now += ms);

describe("two devices", () => {
  it("a photo taken on one arrives on the other without being opened, and is then there offline", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage)];
    const meal = await take(phone, thumb(3_000));
    const body = await take(phone, thumb(4_000), "progress");
    await phone.photos.service.sync();
    follow(phone, tablet);
    await tablet.photos.service.sync();
    await arrived(tablet, meal.path);
    await arrived(tablet, body.path);
    expect(tablet.photos.service.status().arrivals).toBe(2);
    storage.down = true;
    await expect(tablet.photos.service.resolve(meal)).resolves.toBe("blob:test/3000-image/webp");
    expect(tablet.photos.service.status().pending).toBe(0);
  });

  it("freeing space never deletes the only copy: the cloud is asked, not guessed from an empty queue", async () => {
    const storage = fakeStorage();
    const safe = await contentPath("foods", thumb());
    const only = await contentPath("foods", thumb(300, "image/webp", 7));
    storage.objects.set(`${PHOTO_UID}/${safe}`, { blob: thumb(), contentType: "image/webp" });
    const phone = testPhotos({ storage, clock, references: async () => new Map([[safe, 1], [only, 1]]) });
    // Neither has anything waiting: the second was lost by the cloud, or refused before the app was restarted.
    await phone.local.putBlob({ path: safe, blob: thumb(), updatedAt: 1 });
    await phone.local.putBlob({ path: only, blob: thumb(300, "image/webp", 7), updatedAt: 1 });
    expect((await phone.service.freeCache()).count).toBe(1);
    expect(await phone.local.paths()).toEqual([only]);
  });

  it("freeing space deletes nothing while the cloud cannot be asked", async () => {
    const storage = fakeStorage();
    const path = await contentPath("foods", thumb());
    storage.objects.set(`${PHOTO_UID}/${path}`, { blob: thumb(), contentType: "image/webp" });
    const phone = testPhotos({ storage, clock, references: async () => new Map([[path, 1]]) });
    await phone.local.putBlob({ path, blob: thumb(), updatedAt: 1 });
    storage.down = true;
    expect((await phone.service.freeCache()).count).toBe(0);
    expect(await phone.local.paths()).toEqual([path]);
  });

  it("the space that was freed is not filled again by fetching ahead; a photo that is shown still arrives", async () => {
    const storage = fakeStorage();
    const path = await contentPath("foods", thumb());
    storage.objects.set(`${PHOTO_UID}/${path}`, { blob: thumb(), contentType: "image/webp" });
    const phone = testPhotos({ storage, clock, references: async () => new Map([[path, 1]]) });
    await phone.local.putBlob({ path, blob: thumb(), updatedAt: 1 });
    expect((await phone.service.freeCache()).count).toBe(1);
    await phone.service.sync();
    await new Promise((done) => setTimeout(done, 50));
    expect(await phone.local.paths()).toEqual([]);
    expect(await phone.service.resolve({ path, updatedAt: 1 })).not.toBeNull();
  });

  it("records that arrive while a comparison is reading the old ones are compared too, at once", async () => {
    const storage = fakeStorage();
    const path = await contentPath("foods", thumb());
    storage.objects.set(`${PHOTO_UID}/${path}`, { blob: thumb(), contentType: "image/webp" });
    let refs = new Map<string, number>();
    let asked = 0;
    const tablet: TestPhotos = testPhotos({
      storage,
      clock,
      references: async () => {
        const seen = refs;
        if (++asked === 1) {
          // The sync of the records ends right here, after this read, and asks for the photos.
          refs = new Map([[path, 1]]);
          void tablet.service.sync();
        }
        return seen;
      },
    });
    await tablet.service.sync();
    await vi.waitFor(async () => expect(await tablet.local.paths()).toEqual([path]));
  });

  it("a record that arrives before its photo is asked for again until the photo is there", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage)];
    storage.down = true;
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    storage.down = false;
    follow(phone, tablet);
    await tablet.photos.service.sync();
    expect(await has(tablet, photo.path)).toBe(false);
    await phone.photos.service.sync();
    later();
    await tablet.photos.service.sync();
    await arrived(tablet, photo.path);
  });

  it("the same photo changed on both while offline: both pictures reach the cloud, nothing is overwritten, both devices show the one the records keep", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage)];
    storage.down = true;
    const mine = await take(phone, thumb(2_000, "image/webp", 1));
    const theirs = await take(tablet, thumb(2_000, "image/webp", 2));
    expect(mine.path).not.toBe(theirs.path);
    storage.down = false;
    await phone.photos.service.sync();
    await tablet.photos.service.sync();
    expect(names(storage)).toEqual([mine.path, theirs.path].sort());
    // The records resolve to the tablet's.
    follow(tablet, phone);
    later();
    await phone.photos.service.sync();
    await arrived(phone, theirs.path);
    // The one that lost is still on the phone: a restore point can bring it back for 30 days.
    expect(await has(phone, mine.path)).toBe(true);
  });

  it("the same picture chosen on both is stored and sent once", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage)];
    const one = await take(phone, thumb());
    await phone.photos.service.sync();
    const two = await take(tablet, thumb());
    await tablet.photos.service.sync();
    expect(two.path).toBe(one.path);
    expect(storage.calls.filter((call) => call.startsWith("upload:"))).toHaveLength(1);
    expect(tablet.photos.service.status().pending).toBe(0);
    expect(tablet.photos.service.place(two.path)).toBe("cloud");
  });

  it("deleting a photo removes it from the cloud after the grace period, and from the other device after 30 days", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage)];
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    follow(phone, tablet);
    await tablet.photos.service.sync();
    await arrived(tablet, photo.path);

    phone.refs.delete(photo.path);
    await phone.photos.service.discard(photo.path);
    follow(phone, tablet);
    await tablet.photos.service.sync();
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([photo.path]);
    later(REMOVE_GRACE_MS + 1);
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([]);
    expect(await has(phone, photo.path)).toBe(false);
    expect(await has(tablet, photo.path)).toBe(true);
    later(FORGET_AFTER_MS);
    await tablet.photos.service.sync();
    expect(await has(tablet, photo.path)).toBe(false);
    expect(names(storage)).toEqual([]);
  });

  it("a deletion does not touch a picture that another record still shows", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    // Two foods, one picture: one is deleted, the reference stays.
    await phone.photos.service.discard(photo.path);
    later(REMOVE_GRACE_MS + 1);
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([photo.path]);
    expect(await has(phone, photo.path)).toBe(true);
    expect(await phone.photos.local.jobs()).toEqual([]);
  });

  it("a photo that vanished from the cloud while a record shows it is sent again by a device that has it", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    storage.objects.clear();
    later(16 * 60_000);
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([photo.path]);
  });

  it("a photo with an old, reusable name is sent only by the device whose version the records keep", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    await phone.photos.service.stage({ path: "food-1.webp", updatedAt: 5 }, thumb(100));
    phone.refs.set("food-1.webp", 9);
    storage.objects.set(`${PHOTO_UID}/food-1.webp`, { blob: thumb(200), contentType: "image/webp" });
    await phone.photos.service.sync();
    expect(storage.objects.get(`${PHOTO_UID}/food-1.webp`)?.blob.size).toBe(200);
    await expect(phone.photos.service.resolve({ path: "food-1.webp", updatedAt: 9 })).resolves.toBe("blob:test/200-image/webp");
  });

  it("fetches only what is shown when the browser saves data", async () => {
    const storage = fakeStorage();
    const [phone, tablet] = [device(storage), device(storage, { mayFetchAhead: async () => false })];
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    follow(phone, tablet);
    await tablet.photos.service.sync();
    expect(tablet.photos.downloads).toEqual([]);
    await expect(tablet.photos.service.resolve(photo)).resolves.toMatch(/^blob:/);
  });
});

describe("room in the cloud", () => {
  it("when the quota is reached the photo waits on the device, says so, and leaves once there is room", async () => {
    const storage = fakeStorage();
    storage.quotaBytes = 5_000;
    const phone = device(storage);
    const first = await take(phone, thumb(4_500));
    await phone.photos.service.sync();
    expect(phone.photos.service.status()).toMatchObject({ pending: 0, noRoom: 0, room: { usedBytes: 4_500, quotaBytes: 5_000, low: true } });
    const second = await take(phone, thumb(1_000));
    await phone.photos.service.sync();
    expect(phone.photos.service.status()).toMatchObject({ pending: 1, noRoom: 1, rejected: [] });
    expect(phone.photos.service.place(second.path)).toBe("no-room");
    // Nothing was sent in vain, and the picture is shown as ever.
    expect(storage.calls).toEqual([`upload:${PHOTO_UID}/${first.path}`]);
    await expect(phone.photos.service.resolve(second)).resolves.toBe("blob:test/1000-image/webp");

    phone.refs.delete(first.path);
    await phone.photos.service.discard(first.path);
    later(REMOVE_GRACE_MS + 1);
    await phone.photos.service.sync();
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([second.path]);
    expect(phone.photos.service.status()).toMatchObject({ pending: 0, noRoom: 0 });
  });

  it("another device filled the room meanwhile: the refusal of the server is understood, not repeated for ever", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    const photo = await take(phone, thumb());
    await phone.photos.service.flush();
    storage.objects.clear();
    storage.calls.length = 0;
    // The first answer still says there is room; the upload is refused.
    const { photoStatus } = storage.session;
    let asked = 0;
    Object.assign(storage.session, { photoStatus: () => (++asked === 1 ? photoStatus() : ((storage.projectFull = true), photoStatus())) });
    storage.failNext = [{ message: "new row violates row-level security policy", status: 400, statusCode: "403" }];
    await phone.photos.service.stage(photo, thumb());
    await phone.photos.service.flush();
    expect(phone.photos.service.place(photo.path)).toBe("no-room");
    expect(storage.calls).toHaveLength(1);
  });

  it("a server without the usage function still receives the photos", async () => {
    const storage = fakeStorage();
    storage.hasStatus = false;
    const phone = device(storage);
    const photo = await take(phone, thumb());
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([photo.path]);
    expect(phone.photos.service.status().room).toBeNull();
  });
});

describe("what may leave and what may enter", () => {
  it("a photo no record of this archive shows is not sent: data of another account stays on the device", async () => {
    const storage = fakeStorage();
    const phone = device(storage, { signedIn: false });
    const photo = await take(phone, thumb());
    // Another person signs in and takes the cloud's data: the records are replaced, the old photo is still here.
    phone.refs.clear();
    phone.photos.signedIn = true;
    await phone.photos.service.sync();
    expect(storage.calls).toEqual([]);
    expect(phone.photos.service.status().pending).toBe(0);
    expect(await has(phone, photo.path)).toBe(true);
    // The records come back (undo of the link): now it goes, however much later.
    later(2 * 24 * 60 * 60_000);
    await phone.photos.service.sync();
    phone.refs.set(photo.path, photo.updatedAt);
    later();
    await phone.photos.service.sync();
    expect(names(storage)).toEqual([photo.path]);
  });

  it("metadata is taken off before sending, and a picture that is not its name's content is not sent", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    const clean = new Uint8Array(await thumb(100, "image/jpeg").arrayBuffer());
    const gps = [...`Exif  GPSLatitude`].map((c) => c.charCodeAt(0));
    const dirty = new Blob([Uint8Array.from([...clean.slice(0, 2), 0xff, 0xe1, 0, gps.length + 2, ...gps, ...clean.slice(2)])], { type: "image/jpeg" });
    phone.refs.set("old.jpg", 1);
    await phone.photos.service.stage({ path: "old.jpg", updatedAt: 1 }, dirty);
    await phone.photos.service.flush();
    const sent = storage.objects.get(`${PHOTO_UID}/old.jpg`)?.blob;
    expect(new Uint8Array((await sent?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(clean);

    const path = await contentPath("foods", thumb(100));
    phone.refs.set(path, 1);
    await phone.photos.service.stage({ path, updatedAt: 1 }, thumb(101));
    await phone.photos.service.flush();
    expect(phone.photos.service.place(path)).toBe("refused");
    expect(names(storage)).toEqual(["old.jpg"]);
  });

  it("a download that is not the promised picture is neither shown nor kept", async () => {
    const storage = fakeStorage();
    const phone = device(storage);
    const path = await contentPath("foods", thumb(100));
    storage.objects.set(`${PHOTO_UID}/${path}`, { blob: thumb(100, "image/webp", 9), contentType: "image/webp" });
    await expect(phone.photos.service.resolve({ path, updatedAt: 1 })).resolves.toBeNull();
    storage.objects.set(`${PHOTO_UID}/x.webp`, { blob: new Blob(["<script>"], { type: "image/webp" }), contentType: "image/webp" });
    await expect(phone.photos.service.resolve({ path: "x.webp", updatedAt: 1 })).resolves.toBeNull();
    expect(await phone.photos.local.paths()).toEqual([]);
  });

  it("a deletion undone before the photo was ever sent does not lose the upload", async () => {
    const storage = fakeStorage();
    const phone = device(storage, { signedIn: false });
    const photo = await take(phone, thumb());
    await phone.photos.service.discard(photo.path);
    await phone.photos.service.cancelDiscard(photo.path);
    phone.photos.signedIn = true;
    await phone.photos.service.flush();
    expect(names(storage)).toEqual([photo.path]);
  });

  it("a deleted photo leaves this device even without an account", async () => {
    const phone = device(fakeStorage(), { signedIn: false });
    const photo = await take(phone, thumb());
    phone.refs.delete(photo.path);
    await phone.photos.service.discard(photo.path);
    later(REMOVE_GRACE_MS + 1);
    await phone.photos.service.flush();
    expect(await has(phone, photo.path)).toBe(false);
  });

  it("a device without room for more pictures keeps the ones it has and still shows the new one", async () => {
    const storage = fakeStorage();
    const local = createMemoryPhotoLocal();
    const full = { ...local, putBlob: async () => Promise.reject(new DOMException("full", "QuotaExceededError")) };
    const tablet = testPhotos({ storage, clock, local: full, references: async () => new Map([["a.webp", 1]]) });
    storage.objects.set(`${PHOTO_UID}/a.webp`, { blob: thumb(300), contentType: "image/webp" });
    await tablet.service.sync();
    await expect(tablet.service.resolve({ path: "a.webp", updatedAt: 1 })).resolves.toBe("blob:test/300-image/webp");
    expect(tablet.service.status().arrivals).toBe(0);
  });
});
