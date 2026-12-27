import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { PHOTO_UID, testPhotos, thumb } from "./photo/test-support";
import { fakeOff, food, offProduct, openAt, seedFood } from "./test-support";

vi.mock("./photo/resize", async (importOriginal) => ({ ...(await importOriginal<typeof import("./photo/resize")>()), thumbnailFromFile: vi.fn() }));
const resize = await import("./photo/resize");
const makeThumbnail = vi.mocked(resize.thumbnailFromFile);

const OFF_SMALL = "https://images.openfoodfacts.org/images/products/800/front_it.200.jpg";
const OFF_LARGE = "https://images.openfoodfacts.org/images/products/800/front_it.400.jpg";
const per100 = { kcal: 350, protein: 12, carbs: 72, fat: 1.5 };
const nil = { fibre: null, sugars: null, saturated: null, salt: null };
const offPhoto = { source: "open-food-facts" as const, url: OFF_SMALL, largeUrl: OFF_LARGE };
const stored = async (test: Awaited<ReturnType<typeof createTestRuntime>>, collection: string) => test.runtime.data.store.list(collection);

beforeEach(() => {
  makeThumbnail.mockReset();
  localStorage.clear();
});

describe("Nutri-Score and photos in the list", () => {
  it("shows the letter with its name, the picture lazily, a placeholder where there is none, and the credit for Open Food Facts pictures", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Pasta", per100, photo: offPhoto, nutriScore: { grade: "b", source: "open-food-facts", readFrom: { basis: "g", per100: { ...per100, ...nil } } } }));
    await seedFood(test, food({ name: "Riso", per100 }));
    await openAt("/foods", test, { photos: testPhotos().service });
    const pasta = (await screen.findByRole("link", { name: "Pasta" })).closest("li") as HTMLElement;
    const riso = screen.getByRole("link", { name: "Riso" }).closest("li") as HTMLElement;

    const badge = within(pasta).getByRole("img", { name: "Nutri-Score B" });
    expect(badge.textContent).toBe("B");
    const picture = pasta.querySelector("img[src]") as HTMLImageElement;
    expect(picture.getAttribute("src")).toBe(OFF_SMALL);
    expect(picture.getAttribute("loading")).toBe("lazy");
    expect(picture.getAttribute("alt")).toBe("");

    expect(within(riso).queryByRole("img")).toBeNull();
    expect(riso.querySelector("img")).toBeNull();
    expect(riso.querySelector('[data-state="placeholder"]')).not.toBeNull();
    expect(screen.getByText(/Open Food Facts contributors, licenza CC BY-SA 3\.0/)).toBeTruthy();
  });

  it("marks a letter as dated when the values changed after it was read, and says so to a screen reader", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Pasta", per100: { ...per100, kcal: 360 }, nutriScore: { grade: "c", source: "open-food-facts", readFrom: { basis: "g", per100: { ...per100, ...nil } } } }));
    await openAt("/foods", test, { photos: testPhotos().service });
    const badge = await screen.findByRole("img", { name: "Nutri-Score C, letto prima delle tue modifiche" });
    expect(badge.textContent).toBe("C*");
  });

  it("speaks English when the language is English, and shows no credit without an Open Food Facts picture", async () => {
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Rice", per100, nutriScore: { grade: "a", source: "user" } }));
    await openAt("/foods", test, { locale: "en", photos: testPhotos().service });
    expect(await screen.findByRole("img", { name: "Nutri-Score A" })).toBeTruthy();
    expect(screen.queryByText(/CC BY-SA/)).toBeNull();
  });

  it("shows a photo of the athlete's own, fetched through the storage and not through any public address", async () => {
    const photos = testPhotos();
    photos.storage.objects.set(`${PHOTO_UID}/mine.webp`, { blob: thumb(640), contentType: "image/webp" });
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Yogurt", per100, photo: { source: "own", path: "mine.webp", bytes: 640, updatedAt: 5 } }));
    await openAt("/foods", test, { photos: photos.service });
    const row = (await screen.findByRole("link", { name: "Yogurt" })).closest("li") as HTMLElement;
    await waitFor(() => expect(row.querySelector("img")?.getAttribute("src")).toBe("blob:test/640-image/webp"));
    expect(photos.storage.calls).toEqual([`sign:${PHOTO_UID}/mine.webp`]);
  });

  it("says how many photos wait for the cloud, and that one was refused", async () => {
    const photos = testPhotos();
    photos.storage.down = true;
    await photos.service.stage({ path: "a.webp", updatedAt: 1 }, thumb());
    await photos.service.flush();
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Riso", per100 }));
    await openAt("/foods", test, { photos: photos.service });
    expect(await screen.findByText(/1 foto in attesa di essere inviate al cloud/)).toBeTruthy();
  });

  it("stays quiet about pending photos when nobody is signed in: the app is local-only by choice", async () => {
    const photos = testPhotos({ signedIn: false });
    await photos.service.stage({ path: "a.webp", updatedAt: 1 }, thumb());
    const test = await createTestRuntime();
    await seedFood(test, food({ name: "Riso", per100 }));
    await openAt("/foods", test, { photos: photos.service });
    await screen.findByRole("link", { name: "Riso" });
    expect(screen.queryByText(/in attesa di essere inviate/)).toBeNull();
  });
});

describe("Open Food Facts preview and import with letter and photo", () => {
  it("shows the letter and the picture, and what was imported is saved with the letter's values and the picture", async () => {
    const off = fakeOff();
    off.state.products.set("8001234567897", offProduct({ nutriScoreGrade: "d", images: { frontSmall: OFF_SMALL, front: OFF_LARGE, image: null } }));
    const test = await createTestRuntime();
    const user = userEvent.setup();
    await openAt("/foods/off/8001234567897", test, { off, photos: testPhotos().service });
    expect(await screen.findByRole("img", { name: "Nutri-Score D" })).toBeTruthy();
    expect(document.querySelector(`img[src="${OFF_LARGE}"]`)).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Modifica" }));
    await screen.findByLabelText("Nome");
    expect(screen.getByRole("img", { name: "Nutri-Score D" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Pasta di semola»");
    const data = (await stored(test, "foods"))[0]?.data as { nutriScore: { grade: string; source: string; readFrom: { basis: string; per100: { kcal: number; protein: number; fibre: number } } }; photo: { source: string; url: string; largeUrl: string } };
    expect(data.nutriScore).toMatchObject({ grade: "d", source: "open-food-facts", readFrom: { basis: "g", per100: { kcal: 350, protein: 12, fibre: 3 } } });
    expect(data.photo).toMatchObject({ source: "open-food-facts", url: OFF_SMALL, largeUrl: OFF_LARGE });
  });

  it("marks the imported letter as dated once a value is edited before saving", async () => {
    const off = fakeOff();
    off.state.products.set("8001234567897", offProduct({ nutriScoreGrade: "a" }));
    const user = userEvent.setup();
    await openAt("/foods/off/8001234567897", await createTestRuntime(), { off, photos: testPhotos().service });
    await user.click(await screen.findByRole("button", { name: "Modifica" }));
    const energy = (await screen.findByLabelText("Energia (kcal)")) as HTMLInputElement;
    await user.clear(energy);
    await user.type(energy, "400");
    expect(await screen.findByRole("img", { name: "Nutri-Score A, letto prima delle tue modifiche" })).toBeTruthy();
    expect(screen.getByText("Lettera di Open Food Facts; i valori sono stati modificati dopo.")).toBeTruthy();
  });

  it("tells when a letter or a picture address from Open Food Facts was not valid and was left out", async () => {
    const off = fakeOff();
    off.state.products.set("8001234567897", offProduct({ nutriScoreGrade: "z", images: { frontSmall: "https://evil.example.com/x.jpg", front: null, image: null } }));
    await openAt("/foods/off/8001234567897", await createTestRuntime(), { off, photos: testPhotos().service });
    expect(await screen.findByText(/lettera Nutri-Score non valida/)).toBeTruthy();
    expect(screen.getByText(/indirizzo di foto non valido/)).toBeTruthy();
    expect(document.querySelector("img[src*=evil]")).toBeNull();
  });
});

describe("the photo of a food in its editor", () => {
  const file = new File([new Uint8Array(10)], "pasta.jpg", { type: "image/jpeg" });

  it("takes a photo, saves the thumbnail on the device and in the cloud under the account's folder, and records a relative path", async () => {
    makeThumbnail.mockResolvedValue({ ok: true, value: thumb(12_345) });
    const photos = testPhotos();
    const test = await createTestRuntime();
    const riso = food({ name: "Riso", per100 });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test, { photos: photos.service });
    await screen.findByLabelText("Nome");
    expect(screen.getByText("Nessuna foto")).toBeTruthy();
    await user.upload(screen.getByTestId("photo-file"), file);
    expect(await screen.findByRole("button", { name: "Cambia foto" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Riso»");

    const data = (await stored(test, "foods"))[0]?.data as { photo: { source: string; path: string; bytes: number; updatedAt: number } };
    expect(data.photo).toMatchObject({ source: "own", path: expect.stringMatching(/^foods\/[0-9a-f]{64}\.webp$/), bytes: 12_345 });
    expect(data.photo.path).not.toContain(PHOTO_UID);
    await photos.service.flush();
    expect(photos.storage.objects.get(`${PHOTO_UID}/${data.photo.path}`)?.blob.size).toBe(12_345);
    expect(photos.service.status().pending).toBe(0);
  });

  it("saves the food even when the cloud cannot be reached, and keeps the picture waiting", async () => {
    makeThumbnail.mockResolvedValue({ ok: true, value: thumb(1_000, "image/jpeg") });
    const photos = testPhotos({ signedIn: false });
    const test = await createTestRuntime();
    const riso = food({ name: "Riso", per100 });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test, { photos: photos.service });
    await screen.findByLabelText("Nome");
    await user.upload(screen.getByTestId("photo-file"), file);
    await user.click(await screen.findByRole("button", { name: "Togli la foto" }).then(() => screen.getByRole("button", { name: "Salva" })));
    await screen.findByText("Salvato «Riso»");
    const { path } = ((await stored(test, "foods"))[0]?.data as { photo: { path: string } }).photo;
    expect(path).toMatch(/^foods\/[0-9a-f]{64}\.jpg$/);
    expect(photos.service.status().pending).toBe(1);
    photos.signedIn = true;
    await photos.service.flush();
    expect(photos.storage.objects.has(`${PHOTO_UID}/${path}`)).toBe(true);
  });

  it("lets the person turn the photo and crop it square before it is saved, from the same file (SNW-555)", async () => {
    makeThumbnail.mockResolvedValue({ ok: true, value: thumb(900) });
    const test = await createTestRuntime();
    const riso = food({ name: "Riso", per100 });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test, { photos: testPhotos().service });
    await screen.findByLabelText("Nome");
    expect(screen.queryByRole("button", { name: "Ruota" })).toBeNull();
    await user.upload(screen.getByTestId("photo-file"), file);
    await user.click(await screen.findByRole("button", { name: "Ruota" }));
    await user.click(screen.getByRole("switch", { name: "Ritaglio quadrato" }));
    await user.click(screen.getByRole("button", { name: "Ruota" }));
    await waitFor(() => expect(makeThumbnail).toHaveBeenCalledTimes(4));
    expect(makeThumbnail.mock.calls.map((c) => c[1])).toEqual([{ turns: 0, square: false }, { turns: 1, square: false }, { turns: 1, square: true }, { turns: 2, square: true }]);
    expect(makeThumbnail.mock.calls.every((c) => c[0] === file)).toBe(true);
  });

  it("says when an image cannot be read or cannot be made small enough, and changes nothing", async () => {
    makeThumbnail.mockResolvedValueOnce({ ok: false, error: "unreadable" }).mockResolvedValueOnce({ ok: false, error: "too-big" });
    const test = await createTestRuntime();
    const riso = food({ name: "Riso", per100 });
    await seedFood(test, riso);
    const user = userEvent.setup();
    await openAt(`/foods/${riso.id}`, test, { photos: testPhotos().service });
    await screen.findByLabelText("Nome");
    await user.upload(screen.getByTestId("photo-file"), file);
    expect((await screen.findByRole("alert")).textContent).toContain("Non riesco a leggere questa immagine");
    await user.upload(screen.getByTestId("photo-file"), file);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("sotto i 256 KB"));
    expect(screen.getByText("Nessuna foto")).toBeTruthy();
  });

  it("removes the photo of a food: the record loses it and the old object is queued for removal after the grace period", async () => {
    const photos = testPhotos();
    await photos.service.stage({ path: "yog.webp", updatedAt: 9 }, thumb());
    await photos.service.flush();
    const test = await createTestRuntime();
    const yogurt = food({ name: "Yogurt", per100, photo: { source: "own", path: "yog.webp", bytes: 2000, updatedAt: 9 } });
    await seedFood(test, yogurt);
    const user = userEvent.setup();
    await openAt(`/foods/${yogurt.id}`, test, { photos: photos.service });
    await screen.findByLabelText("Nome");
    expect(screen.getByText("La tua foto, una miniatura (256 KB al massimo) nel tuo spazio privato.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Togli la foto" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Salvato «Yogurt»");
    expect(((await stored(test, "foods"))[0]?.data as Record<string, unknown>)["photo"] ?? null).toBeNull();
    expect(photos.storage.objects.size).toBe(1);
    expect(await photos.local.jobs()).toMatchObject([{ path: "yog.webp", kind: "remove" }]);
  });

  it("deleting a food queues its photo for removal, and the undo of the deletion cancels that", async () => {
    const photos = testPhotos();
    await photos.service.stage({ path: "yog.webp", updatedAt: 9 }, thumb());
    await photos.service.flush();
    const test = await createTestRuntime();
    const yogurt = food({ name: "Yogurt", per100, photo: { source: "own", path: "yog.webp", bytes: 2000, updatedAt: 9 } });
    await seedFood(test, yogurt);
    const user = userEvent.setup();
    await openAt(`/foods/${yogurt.id}`, test, { photos: photos.service });
    await screen.findByLabelText("Nome");
    await user.click(screen.getByRole("button", { name: "Elimina" }));
    await screen.findByText(/Eliminato «Yogurt»/);
    await waitFor(async () => expect(await photos.local.jobs()).toMatchObject([{ path: "yog.webp", kind: "remove" }]));
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await photos.local.jobs()).toEqual([]));
    expect(photos.storage.objects.size).toBe(1);
  });
});
