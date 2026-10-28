import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeOff, networkDown, offProduct } from "../test-support";
import { barsFrame, eanModules, matrixFrame } from "./test-frames";
import { fakeEnv, openCapture } from "./test-support";
import BarcodeFormat from "@zxing/library/esm/core/BarcodeFormat";
import QRCodeWriter from "@zxing/library/esm/core/qrcode/QRCodeWriter";

/*
  The scan screen over a camera that shows synthetic pictures, the real JavaScript decoder, and an invented Open Food Facts.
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
  const opened = await openCapture("/foods/scan", test, { env, off });
  return { ...opened, env, off };
}

describe("the editor", () => {
  it("has a Scan button next to the barcode and a Photo button next to the label, which open their screens", async () => {
    const user = userEvent.setup();
    const { router } = await openCapture("/foods/new", await createTestRuntime());
    await user.click(await screen.findByRole("button", { name: "Foto" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
    await router.navigate("/foods/new");
    await user.click(await screen.findByRole("button", { name: "Scansiona" }));
    expect(router.state.location.pathname).toBe("/foods/scan");
  });
});

describe("scanning a code", () => {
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
    await user.click(screen.getByRole("button", { name: "Fotografa l'etichetta" }));
    expect(router.state.location.pathname).toBe("/foods/photo");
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
    await user.click(await screen.findByRole("button", { name: "Scansiona di nuovo" }));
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

  it("has no torch button when the camera has no torch", async () => {
    await openScan([blank]);
    await screen.findByText("Inquadra il codice nel riquadro e tieni fermo");
    expect(screen.queryByRole("button", { name: /torcia/ })).toBeNull();
  });

  it("closes the camera when the person leaves the screen", async () => {
    const { env, router } = await openScan([blank]);
    await screen.findByText("Inquadra il codice nel riquadro e tieni fermo");
    await router.navigate("/foods");
    await waitFor(() => expect(env.camera.stopped).toBe(1));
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
    it(`says why («${problem}») in words and leaves the code to be typed`, async () => {
      const env = fakeEnv();
      env.camera.problem = problem;
      await openScan([], { env });
      expect(await screen.findByText(title)).toBeTruthy();
      expect(screen.getByLabelText("Codice a barre")).toBeTruthy();
    });
  }

  it("lets a code be typed, checks it, and looks it up", async () => {
    const env = fakeEnv();
    env.camera.problem = "denied";
    const off = fakeOff();
    off.state.products.set(CODE, offProduct());
    const user = userEvent.setup();
    await openScan([], { env, off });
    await user.click(await screen.findByLabelText("Codice a barre"));
    await user.type(screen.getByLabelText("Codice a barre"), "8001234567890");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    expect(await screen.findByText("L'ultima cifra non torna: controlla di aver scritto bene il codice.")).toBeTruthy();
    expect(off.calls).toEqual([]);
    await user.clear(screen.getByLabelText("Codice a barre"));
    await user.type(screen.getByLabelText("Codice a barre"), "800 1234-567897");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    expect(await screen.findByText("Pasta di semola")).toBeTruthy();
  });

  it("offers a new try when the problem can pass (denied, busy), and no try when it cannot (no camera)", async () => {
    const env = fakeEnv();
    env.camera.problem = "busy";
    const user = userEvent.setup();
    await openScan([blank], { env });
    env.camera.problem = null;
    await user.click(await screen.findByRole("button", { name: "Riprova" }));
    await screen.findByText("Inquadra il codice nel riquadro e tieni fermo");
    expect(env.camera.opened).toBe(1);

    const nocamera = fakeEnv();
    nocamera.camera.problem = "no-camera";
    await openScan([blank], { env: nocamera });
    await screen.findAllByText("Nessuna fotocamera trovata");
    expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
  });
});
