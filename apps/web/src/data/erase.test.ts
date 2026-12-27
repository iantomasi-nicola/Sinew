import "fake-indexeddb/auto";
import { putRecord } from "@sinew/data";
import { afterEach, expect, it, vi } from "vitest";
import { createIdbPendingStore } from "../features/foods/capture/pending";
import { createMemoryPhotoLocal } from "../features/foods/photo/local";
import { createTestRuntime } from "../test-support/runtime";
import { eraseDevice } from "./erase";

const RECORD = { collection: "sandbox", id: "00000000-0000-4000-8000-000000000001" };
const PHOTO = { id: "00000000-0000-4000-8000-000000000002", base64: "QUJD", thumb: "data:image/jpeg;base64,QUJD", scan: null, role: "label" as const };

afterEach(() => localStorage.clear());

async function used() {
  const { runtime } = await createTestRuntime({ signedIn: true });
  await putRecord(runtime.data.ctx, RECORD, { text: "private" });
  await runtime.data.store.setSecret("ai", "synthetic-key");
  const photos = createMemoryPhotoLocal();
  await photos.putBlob({ path: "a.webp", blob: new Blob(["x"]), updatedAt: 1 });
  localStorage.setItem("sinew.auth", "session");
  localStorage.setItem("sinew.draft./foods/new", "{}");
  localStorage.setItem("sinew.usda.searches.v1", "{}");
  localStorage.setItem("another-app", "kept");
  return { runtime, photos };
}

it("leaves no record, key, picture, waiting photo, draft or session on the device, and touches nothing of others", async () => {
  const { runtime, photos } = await used();
  const pending = createIdbPendingStore();
  await pending.save("/foods/new", [PHOTO] as unknown as Parameters<typeof pending.save>[1]);
  await eraseDevice(runtime, photos);
  expect(await runtime.data.store.allRecords()).toEqual([]);
  expect(await runtime.data.store.secrets()).toEqual({});
  expect(await photos.getBlob("a.webp")).toBeUndefined();
  expect(await pending.load("/foods/new")).toEqual([]);
  expect(Object.keys(localStorage)).toEqual(["another-app"]);
  expect(runtime.sync.getSnapshot().auth).toBe("signed-out");
});

it("works without the network, and says so when the archive cannot be emptied", async () => {
  const offline = await used();
  vi.spyOn(offline.runtime.sync, "signOut").mockRejectedValue(new Error("offline"));
  await eraseDevice(offline.runtime, offline.photos);
  expect(await offline.runtime.data.store.allRecords()).toEqual([]);

  const broken = await used();
  vi.spyOn(broken.runtime.data.store, "eraseAll").mockRejectedValue(new Error("disk"));
  await expect(eraseDevice(broken.runtime, broken.photos)).rejects.toThrow("disk");
});
