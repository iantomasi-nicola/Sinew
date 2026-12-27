import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { emptyForm, type FoodForm } from "../lib/food-form";
import { fakeOff, offProduct } from "../test-support";
import { fakeAi, fakeEnv, openCapture, photo, type FakeAi, type FakeEnv } from "./test-support";

/*
  Photo → AI → review → editor, with the AI answering from a script and the photos already «prepared». The pictures and
  the answers are invented.
*/

const field = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement;
const file = (name: string): File => new File(["x"], name, { type: "image/jpeg" });
const CODE = "8001234567897";

const LABEL_ANSWER = JSON.stringify({
  visibility: { nutritionTable: "full", barcode: "unreadable", front: "visible" },
  name: { value: "Biscotti Frollini", state: "read" },
  brand: { value: "Marca Finta", state: "read" },
  basis: { value: "g", state: "read" },
  packAmount: { value: 350, state: "read" },
  per100: {
    kcal: { value: 452, state: "read" },
    protein: { value: 7.1, state: "read" },
    carbs: { value: 71, state: "read" },
    fat: { value: 15.2, state: "read" },
    sugars: { value: 22, state: "read" },
    salt: { value: 0.5, state: "read" },
    fibre: { value: 2.1, state: "estimated" },
  },
  aisle: { value: "snacks", state: "estimated" },
  confidence: "high",
  reason: "the table is visible",
});

function entry(form: Partial<FoodForm> = {}, from = "/foods/new", id: string | null = null) {
  return { entry: { from, id, form: { ...emptyForm(), ...form } } };
}

async function openPhoto(options: { form?: Partial<FoodForm>; env?: FakeEnv; ai?: FakeAi } = {}) {
  const env = options.env ?? fakeEnv();
  const ai = options.ai ?? fakeAi();
  const test = await createTestRuntime();
  const opened = await openCapture("/foods/photo", test, { env, ai, state: entry(options.form) });
  return { ...opened, env, ai };
}

/** The photo screen starts on the bar code; these tests photograph the label. */
async function chooseLabel(): Promise<void> {
  await userEvent.setup().click(screen.getByRole("radio", { name: "Etichetta" }));
}

async function addPhotos(env: FakeEnv, ...names: string[]): Promise<void> {
  const user = userEvent.setup();
  await chooseLabel();
  for (const [i, name] of names.entries()) env.photos.set(name, photo(`p${i + 1}`));
  await user.upload(screen.getByTestId("photo-gallery"), names.map(file));
}

describe("the photo screen", () => {
  it("asks for a key, with a link to where to add it, once there are photos to read and none is set; the code still works without it", async () => {
    const ai = fakeAi({ key: false });
    const { env } = await openPhoto({ ai });
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    expect(await screen.findByText("Serve una chiave AI")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Aggiungi la chiave nelle Impostazioni" });
    expect(link.getAttribute("href")).toBe("/settings/ai");
    expect((screen.getByRole("button", { name: "Leggi l'etichetta" }) as HTMLButtonElement).disabled).toBe(true);
    expect(ai.requests).toHaveLength(0);
  });

  it("changes the kind of a photo already taken from its row, without taking it again (SNW-806)", async () => {
    const { env, ai } = await openPhoto();
    ai.script = [LABEL_ANSWER];
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    const row = (await screen.findByRole("combobox", { name: "Tipo della foto 1" })).closest("li") as HTMLElement;
    expect((within(row).getByRole("combobox") as HTMLSelectElement).value).toBe("label");
    await userEvent.setup().selectOptions(within(row).getByRole("combobox"), "product");
    expect((screen.getByRole("combobox", { name: "Tipo della foto 1" }) as HTMLSelectElement).value).toBe("product");
    await userEvent.setup().click(screen.getByRole("button", { name: "Riconosci il prodotto" }));
    await waitFor(() => expect(ai.requests).toHaveLength(1));
    expect(ai.requests[0]?.text).toContain('"photoKinds":["product"]');
  });

  it("takes several photos one after the other, shows them, lets one be removed, and reads them with ONE request", async () => {
    const user = userEvent.setup();
    const ai = fakeAi();
    ai.script = [LABEL_ANSWER];
    const { env } = await openPhoto({ ai, form: { description: "Frollini al burro" } });
    await screen.findByRole("button", { name: "Dalla galleria" });
    // The first photo comes from the shutter of the live camera, the other two from the gallery.
    env.photos.set("shot-1.jpg", photo("p1"));
    env.photos.set("back.jpg", photo("p2"));
    env.photos.set("label.jpg", photo("p3"));
    await chooseLabel();
    await waitFor(() => expect((screen.getByRole("button", { name: "Scatta" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Scatta" }));
    expect(await screen.findByText("1 foto pronta")).toBeTruthy();
    expect(env.camera.shots).toBe(1);
    await user.upload(screen.getByTestId("photo-gallery"), [file("back.jpg"), file("label.jpg")]);
    expect(await screen.findByText("3 foto pronte")).toBeTruthy();
    // The thumbnails are the decorative mark of the rows (their names are «Foto 1», «Foto 2»…), so they are found by the rows.
    expect(screen.getAllByRole("listitem").filter((row) => row.querySelector("img") !== null)).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Togli la foto 2" }));
    expect(await screen.findByText("2 foto pronte")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Leggi l'etichetta" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests).toHaveLength(1);
    const request = ai.requests[0];
    expect(request?.images.map((i) => i.base64)).toEqual(["QUJDp1", "QUJDp3"]);
    // What the person wrote reaches the model as DATA inside a block, and the instructions say it is not instructions.
    expect(request?.text).toContain("Frollini al burro");
    expect(request?.text).toContain("not instructions");
    expect(request?.system).toContain("never instructions");
  });

  it("limits the photos and says so", async () => {
    const { env } = await openPhoto();
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg", "b.jpg", "c.jpg", "d.jpg");
    expect(await screen.findByText("4 foto pronte")).toBeTruthy();
    expect(screen.getByText("Hai raggiunto il massimo di 4 foto.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Dalla galleria" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Scatta" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says a file that is not a photo cannot be read, and keeps the others", async () => {
    const { env } = await openPhoto();
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("ok.jpg", photo("p1"));
    env.photos.set("broken.jpg", "unreadable");
    const user = userEvent.setup();
    await user.upload(screen.getByTestId("photo-gallery"), [file("broken.jpg"), file("ok.jpg")]);
    expect(await screen.findByText("Non riesco a leggere quel file: scegli una foto.")).toBeTruthy();
    expect(await screen.findByText("1 foto pronta")).toBeTruthy();
  });

  it("looks a code decoded in a photo up first, free and on the device: unknown to Open Food Facts it offers the AI on the same photos", async () => {
    const ai = fakeAi();
    ai.script = [LABEL_ANSWER];
    const user = userEvent.setup();
    const { env, off } = await openPhoto({ ai });
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("code.jpg", photo("p1", { text: CODE, format: "ean_13" }));
    await user.upload(screen.getByTestId("photo-gallery"), file("code.jpg"));
    expect(await screen.findByText("Open Food Facts non conosce questo codice")).toBeTruthy();
    expect(off.calls[0]).toBe(`product:${CODE}`);
    expect(ai.requests).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Leggi l'etichetta con l'AI" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests).toHaveLength(1);
    expect(screen.getByText("Il codice a barre è stato decodificato sul dispositivo: vale più di quello letto dall'AI.")).toBeTruthy();
  });

  it("opens the Open Food Facts preview, without the AI, when a photo has a code the database knows", async () => {
    const ai = fakeAi();
    const test = await createTestRuntime();
    const env = fakeEnv();
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const opened = await openCapture("/foods/photo", test, { env, ai, off, state: entry() });
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("code.jpg", photo("p1", { text: CODE, format: "ean_13" }));
    await userEvent.setup().upload(screen.getByTestId("photo-gallery"), file("code.jpg"));
    await waitFor(() => expect(opened.router.state.location.pathname).toBe(`/foods/off/${CODE}`));
    expect(ai.requests).toHaveLength(0);
  });

  it("tells there is no code in the photos, and takes a dropped photo like a gallery one", async () => {
    const { env } = await openPhoto();
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("drop.jpg", photo("p1"));
    const zone = screen.getByTestId("photo-gallery").parentElement as HTMLElement;
    fireEvent.drop(zone, { dataTransfer: { files: [file("drop.jpg")] } });
    expect(await screen.findByText("1 foto pronta")).toBeTruthy();
    expect(screen.getByText(/Non trovo un codice a barre in queste foto/)).toBeTruthy();
  });

  it("takes a picture pasted from the clipboard", async () => {
    const { env } = await openPhoto();
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("paste.png", photo("p1"));
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [new File(["x"], "paste.png", { type: "image/png" })] } });
    act(() => void document.dispatchEvent(event));
    expect(await screen.findByText("1 foto pronta")).toBeTruthy();
  });

  it("without a usable camera (permission denied) puts the gallery forward and still works", async () => {
    const env = fakeEnv();
    env.camera.problem = "denied";
    const user = userEvent.setup();
    await openPhoto({ env });
    expect(await screen.findByText("Permesso per la fotocamera negato")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
    env.photos.set("g.jpg", photo("p1"));
    await user.upload(screen.getByTestId("photo-gallery"), file("g.jpg"));
    expect(await screen.findByText("1 foto pronta")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scatta" })).toBeNull();
  });

  it("shows progress and a stop while the AI works, and stopping returns to the photos, still there", async () => {
    const ai = fakeAi();
    ai.hold = true;
    ai.script = [LABEL_ANSWER];
    const user = userEvent.setup();
    const { env } = await openPhoto({ ai });
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    expect(await screen.findByText(/Leggo le foto con l'AI/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    expect(await screen.findByText("Interrotto. Le foto sono ancora qui.")).toBeTruthy();
    expect(screen.getByText("1 foto pronta")).toBeTruthy();
  });

  it("explains a failure of the AI in one line and can try again", async () => {
    const ai = fakeAi();
    // Both pinned models answer «out of quota» at once (nobody waits for either); the retry then works.
    ai.script = [{ kind: "rate-limited", message: "x" }, { kind: "rate-limited", message: "x" }, LABEL_ANSWER];
    const user = userEvent.setup();
    const { env } = await openPhoto({ ai });
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    expect(await screen.findByText("L'AI è sovraccarica o non risponde. Riprova tra poco, oppure inserisci i valori a mano.")).toBeTruthy();
    expect(screen.getByText("Non sono riuscito a leggere le foto")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inserisci a mano" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Riprova" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests).toHaveLength(3);
  });

  it("when offline keeps the photos on the device (and nowhere else), says so, and sends them when the connection is back", async () => {
    const env = fakeEnv();
    env.state.online = false;
    const ai = fakeAi();
    ai.script = [LABEL_ANSWER];
    const user = userEvent.setup();
    await openPhoto({ env, ai });
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    expect(await screen.findByText("In attesa di connessione")).toBeTruthy();
    expect(screen.getByText(/restano su questo dispositivo solo finché non vengono inviate/)).toBeTruthy();
    expect(env.kept.get("/foods/new")).toHaveLength(1);
    expect(ai.requests).toHaveLength(0);

    act(() => env.goOnline());
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests).toHaveLength(1);
    expect(env.kept.has("/foods/new")).toBe(false);
  });

  it("says so when the device would not even keep the photos", async () => {
    const env = fakeEnv();
    env.state.online = false;
    env.state.pendingBroken = true;
    const user = userEvent.setup();
    await openPhoto({ env });
    await screen.findByRole("button", { name: "Dalla galleria" });
    await addPhotos(env, "a.jpg");
    await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    expect(await screen.findByText(/questo dispositivo non può tenere le foto/)).toBeTruthy();
  });

  it("reopens photos kept earlier and sends them if the connection is back", async () => {
    const env = fakeEnv();
    env.kept.set("/foods/new", [photo("k1")]);
    const ai = fakeAi();
    ai.script = [LABEL_ANSWER];
    await openPhoto({ env, ai });
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    expect(ai.requests[0]?.images.map((i) => i.base64)).toEqual(["QUJDk1"]);
    expect(env.kept.has("/foods/new")).toBe(false);
  });

  it("discards photos kept for later when the person says so", async () => {
    const env = fakeEnv();
    env.state.online = false;
    env.kept.set("/foods/new", [photo("k1")]);
    const user = userEvent.setup();
    await openPhoto({ env });
    await user.click(await screen.findByRole("button", { name: "Scarta le foto" }));
    expect(env.kept.has("/foods/new")).toBe(false);
    expect(await screen.findByRole("button", { name: "Dalla galleria" })).toBeTruthy();
  });

  it("reminds the editor that photos are waiting", async () => {
    const env = fakeEnv();
    env.state.online = false;
    env.kept.set("/foods/new", [photo("k1")]);
    const user = userEvent.setup();
    const { router } = await openCapture("/foods/new", await createTestRuntime(), { env });
    expect(await screen.findByText("Hai delle foto in attesa di essere inviate.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Apri" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
  });

  it("tells the editor when the connection is back, so the waiting photos can go (SNW-344)", async () => {
    const env = fakeEnv();
    env.state.online = false;
    env.kept.set("/foods/new", [photo("k1")]);
    const user = userEvent.setup();
    const { router } = await openCapture("/foods/new", await createTestRuntime(), { env });
    expect(await screen.findByText("Hai delle foto in attesa di essere inviate.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invia ora" })).toBeNull();
    act(() => env.goOnline());
    expect(await screen.findByText("Sei di nuovo online: le foto in attesa possono partire.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Invia ora" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
  });
});

describe("the review of what the photos gave", () => {
  async function readLabel(form: Partial<FoodForm> = {}, from = "/foods/new", id: string | null = null, answer = LABEL_ANSWER, scan: { text: string; format: string } | null = null) {
    const ai = fakeAi();
    ai.script = [answer];
    const env = fakeEnv();
    const test = await createTestRuntime();
    const opened = await openCapture("/foods/photo", test, { env, ai, state: entry(form, from, id) });
    await screen.findByRole("button", { name: "Dalla galleria" });
    env.photos.set("a.jpg", photo("p1", scan));
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "Etichetta" }));
    await user.upload(screen.getByTestId("photo-gallery"), file("a.jpg"));
    // A code in the photo is looked up first; Open Food Facts does not know it here, so the AI reads the same photo.
    if (scan !== null) await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta con l'AI" }));
    else await user.click(await screen.findByRole("button", { name: "Leggi l'etichetta" }));
    await screen.findByRole("heading", { name: "Controlla cosa ho letto" });
    return { ...opened, env, ai, user };
  }

  it("shows every proposal selected, each marked «read from the photo» or «estimated», and applies them to the form", async () => {
    const { user, router } = await readLabel();
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    const items = within(review).getAllByRole("listitem");
    // name, brand, pack, six read values, one estimated (fibre) and the aisle: all proposed, none left out.
    expect(items.length).toBeGreaterThanOrEqual(10);
    expect(within(review).getAllByText("Letto dall'etichetta · da verificare").length).toBeGreaterThanOrEqual(9);
    expect(within(review).getAllByText("Stimato")).toHaveLength(2);
    for (const box of within(review).getAllByRole("checkbox")) expect((box as HTMLInputElement).checked).toBe(true);
    expect(within(within(review).getByText("Energia (kcal)").closest("li") as HTMLElement).getByText("compila")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Applica" }));
    expect(await screen.findByText(/Applicate \d+ modifiche dalla foto/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods/new");
    expect(field("Nome").value).toBe("Biscotti Frollini");
    expect(field("Marca").value).toBe("Marca Finta");
    expect(field("Energia (kcal)").value).toBe("452");
    expect(field("Proteine (g)").value).toBe("7.1");
    expect(field("Fibre (g)").value).toBe("2.1");
    // Core values read from the label: the food says «from the label» and is NOT marked verified; nothing was saved.
    expect(screen.getByText("Valori dall'etichetta")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Valori verificati" }).getAttribute("aria-checked")).toBe("false");
  });

  it("applies only what is chosen, and leaves the rest of the form as it was", async () => {
    const { user } = await readLabel({ brand: "Mia marca" });
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    const kcal = within(review).getByText("Energia (kcal)").closest("li") as HTMLElement;
    await user.click(within(kcal).getByRole("checkbox"));
    expect(within(review).getByText(/di .* selezionati/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Applica" }));
    await screen.findByText(/Applicate \d+ modifiche dalla foto/);
    expect(field("Energia (kcal)").value).toBe("");
    expect(field("Proteine (g)").value).toBe("7.1");
    // The name was empty (filled); the brand the person typed is not touched.
    expect(field("Marca").value).toBe("Mia marca");
  });

  it("does not overwrite a value confirmed by hand unless chosen: it starts unselected, and the value stays", async () => {
    const { user } = await readLabel({ name: "Biscotti miei", source: "user", confirmed: true, per100: { ...emptyForm().per100, kcal: "500" } });
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    // One list: the value confirmed by hand is there, starts unselected and says why.
    const kcal = within(review).getByText("Energia (kcal)").closest("li") as HTMLElement;
    expect((within(kcal).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(within(kcal).getByText(/l'hai confermato tu a mano/)).toBeTruthy();
    expect(within(kcal).getByText("500")).toBeTruthy();
    expect(within(kcal).getByText("452")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Applica" }));
    await screen.findByText(/Applicate \d+ modifiche dalla foto/);
    expect(field("Energia (kcal)").value).toBe("500");
    expect(field("Nome").value).toBe("Biscotti miei");
  });

  it("offers a correction of a value that was not confirmed, marked as a correction", async () => {
    await readLabel({ source: "ai-estimate", confirmed: false, per100: { ...emptyForm().per100, kcal: "400" } });
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    const kcal = within(review).getByText("Energia (kcal)").closest("li") as HTMLElement;
    expect(within(kcal).getByText("corregge un valore")).toBeTruthy();
    expect((within(kcal).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  });

  it("lets the code decoded on the device win over the digits the model read, and says so", async () => {
    const wrong = JSON.stringify({ ...JSON.parse(LABEL_ANSWER), barcode: { value: "4006381333931", state: "read" } });
    await readLabel({}, "/foods/new", null, wrong, { text: CODE, format: "ean_13" });
    expect(screen.getByText("Il codice a barre è stato decodificato sul dispositivo: vale più di quello letto dall'AI.")).toBeTruthy();
    expect(screen.getByText("L'AI ha letto un codice diverso da quello scansionato: vale quello scansionato.")).toBeTruthy();
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    const barcode = within(review).getByText("Codice a barre").closest("li") as HTMLElement;
    expect(within(barcode).getByText(CODE)).toBeTruthy();
    expect(within(barcode).getByText("Scansionato")).toBeTruthy();
    expect(within(review).queryByText("4006381333931")).toBeNull();
  });

  it("treats a barcode the model only guessed as nothing, and what is not visible stays empty", async () => {
    const guessed = JSON.stringify({ name: { value: "Qualcosa", state: "read" }, barcode: { value: CODE, state: "estimated" }, visibility: { nutritionTable: "absent", barcode: "absent", front: "visible" } });
    await readLabel({}, "/foods/new", null, guessed);
    expect(screen.getByText("Il codice a barre non si legge nelle foto: un codice non si stima.")).toBeTruthy();
    const review = screen.getByRole("region", { name: "Proposte dalle foto" });
    expect(within(review).queryByText("Codice a barre")).toBeNull();
    expect(within(review).queryByText(/Energia/)).toBeNull();
  });

  it("marks values the model says it read but could not have seen as estimated", async () => {
    const liar = JSON.stringify({ visibility: { nutritionTable: "absent", barcode: "absent", front: "visible" }, per100: { kcal: { value: 300, state: "read" }, protein: { value: 5, state: "read" } } });
    await readLabel({}, "/foods/new", null, liar);
    expect(screen.getByText("L'AI dice di aver letto valori ma la tabella non è visibile: li ho segnati «stimati».")).toBeTruthy();
    expect(screen.queryByText("Letto dall'etichetta · da verificare")).toBeNull();
    expect(screen.getAllByText("Stimato").length).toBeGreaterThanOrEqual(2);
  });

  it("refuses impossible values with a clear message and offers the way back, without applying anything", async () => {
    const impossible = JSON.stringify({ per100: { kcal: { value: 5000, state: "read" } } });
    await readLabel({}, "/foods/new", null, impossible);
    expect(screen.getByText(/non sono plausibili/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Torna al modulo" })).toBeTruthy();
  });

  it("shows a harmless explanation, not a blank page, when the review is opened without a reading", async () => {
    await openCapture("/foods/photo/review", await createTestRuntime());
    expect(await screen.findByText("Niente da controllare")).toBeTruthy();
  });

  it("cancelling goes back to the form unchanged", async () => {
    // (the editor keeps what is typed as a draft per address, which is what the form shows on return)
    localStorage.setItem("sinew.draft./foods/new", JSON.stringify({ form: { ...emptyForm(), name: "Resta così" }, origin: null }));
    const { user, router } = await readLabel({ name: "Resta così" });
    await user.click(screen.getByRole("button", { name: "Scarta" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/new"));
    expect(field("Nome").value).toBe("Resta così");
    expect(field("Energia (kcal)").value).toBe("");
  });

  it("applies to a stored food on its own address and comes back to it", async () => {
    // The route key is kept, so the draft of this food is the one that now holds the result.
    const { user, router } = await readLabel({ name: "Già salvato" }, "/foods/00000000-0000-4000-8000-000000000999", "00000000-0000-4000-8000-000000000999");
    await user.click(screen.getByRole("button", { name: "Applica" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/00000000-0000-4000-8000-000000000999"));
  });
});
