import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { emptyForm } from "../lib/food-form";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeOff, networkDown, offProduct } from "../test-support";
import { barsFrame, eanModules, matrixFrame } from "./test-frames";
import { fakeEnv, openCapture } from "./test-support";
import BarcodeFormat from "@zxing/library/esm/core/BarcodeFormat";
import QRCodeWriter from "@zxing/library/esm/core/qrcode/QRCodeWriter";

/*
  The live camera of the photo screen over a camera that shows synthetic pictures, the real JavaScript decoder, and an invented Open Food Facts.
*/

const CODE = "8001234567897";
const field = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement;
const good = barsFrame(eanModules(CODE));
const qrFrame = (text: string) => {
  const m = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, new Map());
  return matrixFrame(Array.from({ length: m.getHeight() }, (_, y) => Array.from({ length: m.getWidth() }, (_, x) => m.get(x, y))), 4);
};
const blank = { data: new Uint8ClampedArray(200 * 100 * 4).fill(255), width: 200, height: 100 };

async function openScan(frames: typeof good[], options: { off?: ReturnType<typeof fakeOff>; env?: ReturnType<typeof fakeEnv> } = {}) {
  const env = options.env ?? fakeEnv();
  env.camera.frames = frames;
  const off = options.off ?? fakeOff();
  const test = await createTestRuntime();
  const opened = await openCapture("/foods/photo", test, { env, off });
  return { ...opened, env, off };
}

/** The camera is open and delivering pictures: the shutter is enabled. */
const cameraLive = (): Promise<void> => waitFor(() => expect((screen.getByRole("button", { name: "Scatta" }) as HTMLButtonElement).disabled).toBe(false));

describe("scanning a code live", () => {
  it("stops by itself at the first valid code, vibrates, shuts the camera and opens the Open Food Facts preview", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const { env, router } = await openScan([blank, good], { off });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/foods/off/${CODE}`));
    expect(await screen.findByText("Pasta di semola")).toBeTruthy();
    expect(env.camera.opened).toBe(1);
    expect(env.camera.stopped).toBeGreaterThanOrEqual(1);
    expect(env.state.vibrations).toEqual([60]);
    // (the real client keeps the answer, so the preview does not ask twice)
    expect(off.calls[0]).toBe(`product:${CODE}`);
  });

  it("ignores a code whose check digit is wrong, says so, and goes on until a good one", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const bad = barsFrame(eanModules("8001234567890"));
    const { router } = await openScan([bad, bad, bad, good], { off });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/foods/off/${CODE}`));
    // The three pictures with a wrong check digit never reached Open Food Facts.
    expect(off.calls.every((c) => c === `product:${CODE}`)).toBe(true);
  });

  it("reduces a QR with a GS1 Digital Link to its GTIN", async () => {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const { router } = await openScan([qrFrame(`https://id.example.test/01/0${CODE}/10/LOT1`)], { off });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/foods/off/${CODE}`));
  });

  it("says a QR that is not a product is not a product, and keeps looking", async () => {
    const { env } = await openScan([qrFrame("https://example.test/menu")]);
    expect(await screen.findByText("Questo codice non è un prodotto: provane un altro.")).toBeTruthy();
    expect(screen.queryByText(/Cerco/)).toBeNull();
    expect(env.camera.stopped).toBe(0);
  });

  it("offers the photo of the label when Open Food Facts does not know the code, and goes on with the photo screen", async () => {
    const user = userEvent.setup();
    const { router } = await openScan([good]);
    expect(await screen.findByText("Open Food Facts non conosce questo codice")).toBeTruthy();
    // Nothing to read yet: the next step is the photo of the label, on the same screen, with the camera back (and the code set aside).
    await user.click(screen.getByRole("button", { name: "Fotografa l'etichetta" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
    expect(await screen.findByRole("button", { name: "Scatta" })).toBeTruthy();
    expect(screen.queryByText("Open Food Facts non conosce questo codice")).toBeNull();
  });

  it("can use just the code: back to the form with the barcode filled in and the camera already closed", async () => {
    const user = userEvent.setup();
    const { router, env } = await openScan([good]);
    await user.click(await screen.findByRole("button", { name: "Usa solo il codice" }));
    expect(await screen.findByText(`Codice a barre inserito: ${CODE}.`)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods/new");
    expect(field("Codice a barre").value).toBe(CODE);
    expect(env.camera.stopped).toBeGreaterThanOrEqual(1);
    // The result is taken out of the address, so a reload does not apply it again.
    expect(router.state.location.state).toBeNull();
  });

  it("says Open Food Facts cannot be reached, without losing the code, and can try again", async () => {
    const user = userEvent.setup();
    const off = fakeOff();
    off.state.error = networkDown();
    await openScan([good], { off });
    expect(await screen.findByText("Non riesco a raggiungere Open Food Facts")).toBeTruthy();
    expect(screen.getByText(new RegExp(CODE))).toBeTruthy();
    off.state.error = null;
    off.state.products.set(CODE, offProduct());
    await user.click(screen.getByRole("button", { name: "Riprova la ricerca" }));
    expect(await screen.findByText("Pasta di semola")).toBeTruthy();
  });

  it("scans again after a code that is not wanted", async () => {
    const user = userEvent.setup();
    const { env } = await openScan([good]);
    await user.click(await screen.findByRole("button", { name: "Cerca un altro codice" }));
    await waitFor(() => expect(env.camera.opened).toBe(2));
  });

  it("switches the torch on and off when the camera has one, and offers none when it has not", async () => {
    const env = fakeEnv();
    env.camera.torch = true;
    const user = userEvent.setup();
    await openScan([blank], { env });
    await user.click(await screen.findByRole("button", { name: "Accendi la torcia" }));
    expect(env.camera.torchOn).toBe(true);
    await user.click(screen.getByRole("button", { name: "Spegni la torcia" }));
    expect(env.camera.torchOn).toBe(false);
  });

  it("brings the product closer (2×) and back when the camera can zoom, and offers nothing when it cannot (SNW-743)", async () => {
    const env = fakeEnv();
    env.camera.zoomMax = 4;
    const user = userEvent.setup();
    await openScan([blank], { env });
    await user.click(await screen.findByRole("button", { name: "Avvicina" }));
    expect(env.camera.zoom).toBe(2);
    await user.click(screen.getByRole("button", { name: "Allontana" }));
    expect(env.camera.zoom).toBe(1);
  });

  it("does not offer zoom when the camera cannot reach 2×", async () => {
    const env = fakeEnv();
    env.camera.zoomMax = 1.5;
    await openScan([blank], { env });
    await cameraLive();
    expect(screen.queryByRole("button", { name: "Avvicina" })).toBeNull();
  });

  it("has no torch button when the camera has no torch", async () => {
    await openScan([blank]);
    await cameraLive();
    expect(screen.queryByRole("button", { name: /torcia/ })).toBeNull();
  });

  it("closes the camera when the person leaves the screen", async () => {
    const { env, router } = await openScan([blank]);
    await cameraLive();
    await router.navigate("/foods");
    await waitFor(() => expect(env.camera.stopped).toBe(1));
  });
});

describe("coming back from the product preview", () => {
  const fromShopping = { entry: { from: "/foods/new?back=%2Fshopping%3Fx%3D1", id: null, form: emptyForm() } };

  async function scanFrom(state: unknown) {
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const env = fakeEnv();
    env.camera.frames = [good];
    const opened = await openCapture("/foods/photo", await createTestRuntime(), { env, off, state });
    await waitFor(() => expect(opened.router.state.location.pathname).toBe(`/foods/off/${CODE}`));
    await screen.findByText("Pasta di semola");
    // The person lowers the phone: a scanner opened again must not see the same barcode at once and jump forward (a camera still on it would).
    env.camera.frames = [blank];
    return opened;
  }

  it("goes back to the scanner it came from, not to the Open Food Facts search (SNW-4702)", async () => {
    const { router } = await scanFrom(null);
    await userEvent.click(screen.getByRole("link", { name: /Scansiona un prodotto/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/photo"));
  });

  it("a product scanned from the shopping list's «Replace with…» is saved and the list opens with it chosen (SNW-4701)", async () => {
    const { router } = await scanFrom(fromShopping);
    const save = screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(false));
    await userEvent.click(save);
    await waitFor(() => expect(router.state.location.pathname).toBe("/shopping"));
    expect(router.state.location.search).toMatch(/^\?x=1&pick=.+/);
  });
});

describe("when the camera cannot be used", () => {
  const cases = [
    ["insecure", "La fotocamera ha bisogno di una connessione sicura"],
    ["unsupported", "Questo browser non permette di usare la fotocamera"],
    ["denied", "Permesso per la fotocamera negato"],
    ["no-camera", "Nessuna fotocamera trovata"],
    ["busy", "La fotocamera è in uso"],
    ["failed", "Non riesco ad aprire la fotocamera"],
  ] as const;

  for (const [problem, title] of cases) {
    it(`says why («${problem}») in words and puts the gallery forward`, async () => {
      const env = fakeEnv();
      env.camera.problem = problem;
      await openScan([], { env });
      expect(await screen.findByText(title)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Dalla galleria" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Scatta" })).toBeNull();
    });
  }

  it("offers a new try when the problem can pass (denied, busy), and no try when it cannot (no camera)", async () => {
    const env = fakeEnv();
    env.camera.problem = "busy";
    const user = userEvent.setup();
    await openScan([blank], { env });
    // The camera frees itself only after the refusal is on screen: clearing it earlier races with the first opening.
    const again = await screen.findByRole("button", { name: "Riprova" });
    env.camera.problem = null;
    await user.click(again);
    await cameraLive();
    expect(env.camera.opened).toBe(1);

    cleanup();
    const nocamera = fakeEnv();
    nocamera.camera.problem = "no-camera";
    await openScan([blank], { env: nocamera });
    await screen.findAllByText("Nessuna fotocamera trovata");
    expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
  });

  it("says the camera cannot be opened, shuts it and offers a new try when the decoder's chunk cannot be downloaded", async () => {
    const env = fakeEnv();
    let downloads = 0;
    const working = env.decoder;
    env.decoder = () => (++downloads === 1 ? Promise.reject(new TypeError("Failed to fetch dynamically imported module")) : working());
    const user = userEvent.setup();
    await openScan([blank], { env });
    const again = await screen.findByRole("button", { name: "Riprova" });
    expect(screen.getByText("Non riesco ad aprire la fotocamera")).toBeTruthy();
    expect(env.camera.stopped).toBe(env.camera.opened);
    await user.click(again);
    await cameraLive();
  });
});

describe("the old address", () => {
  it("/foods/scan goes to the one photo screen (installed shortcuts and old links keep working)", async () => {
    const test = await createTestRuntime();
    const { router } = await openCapture("/foods/scan", test, { env: fakeEnv() });
    await waitFor(() => expect(router.state.location.pathname).toBe("/foods/photo"));
  });
});
