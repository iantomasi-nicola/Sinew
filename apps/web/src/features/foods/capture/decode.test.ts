import BarcodeFormat from "@zxing/library/esm/core/BarcodeFormat";
import QRCodeWriter from "@zxing/library/esm/core/qrcode/QRCodeWriter";
import { describe, expect, it } from "vitest";
import { createFrameDecoder, judgeScan, type Frame, type NativeDetectorConstructor, type ScanHit } from "./decode";
import { barsFrame, eanModules, grainy, matrixFrame } from "./test-frames";
import { decodeFrame } from "./zxing-decode";

/*
  The decoder over synthetic pictures: bars drawn from the published EAN tables and a QR drawn from a matrix. The codes
  are invented. The JavaScript engine is the one a Safari/Firefox/Linux browser runs, so it is tested for real; the
  native one is tested with a fake `BarcodeDetector`.
*/

const EAN13 = "8001234567897";
const EAN8 = "96385074";
const UPCA = "036000291452";

const qrFrame = (text: string, scale = 4): Frame => {
  const matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, new Map());
  return matrixFrame(Array.from({ length: matrix.getHeight() }, (_, y) => Array.from({ length: matrix.getWidth() }, (_, x) => matrix.get(x, y))), scale);
};

describe("the JavaScript decoder", () => {
  it("reads an EAN-13 and an EAN-8 drawn from the published tables", () => {
    expect(decodeFrame(barsFrame(eanModules(EAN13)))).toEqual({ text: EAN13, format: "ean_13" });
    expect(decodeFrame(barsFrame(eanModules(EAN8)))).toEqual({ text: EAN8, format: "ean_8" });
  });

  it("reads a UPC-A (an EAN-13 that starts with 0) as the twelve digits it is printed with", () => {
    const hit = decodeFrame(barsFrame(eanModules(`0${UPCA}`)));
    expect(hit?.text).toBe(UPCA);
    expect(judgeScan(hit as ScanHit)).toEqual({ kind: "gtin", gtin: `0${UPCA}` });
  });

  it("reads a code in poor light, with grain", () => {
    expect(decodeFrame(grainy(barsFrame(eanModules(EAN13)), 25))?.text).toBe(EAN13);
  });

  it("reads a QR code", () => {
    expect(decodeFrame(qrFrame("hello qr"))?.text).toBe("hello qr");
  });

  it("finds nothing in a blank picture, an empty one, or noise, and does not throw", () => {
    const blank: Frame = { data: new Uint8ClampedArray(200 * 100 * 4).fill(255), width: 200, height: 100 };
    expect(decodeFrame(blank)).toBeNull();
    expect(decodeFrame({ data: new Uint8ClampedArray(0), width: 0, height: 0 })).toBeNull();
    expect(decodeFrame({ data: new Uint8ClampedArray(16), width: 100, height: 100 })).toBeNull();
    expect(decodeFrame(grainy(blank, 120))).toBeNull();
  });
});

describe("what counts as a product code", () => {
  it("accepts a valid EAN-13 and refuses a wrong check digit, which is never fixed", () => {
    expect(judgeScan({ text: EAN13, format: "ean_13" })).toEqual({ kind: "gtin", gtin: EAN13 });
    expect(judgeScan({ text: "8001234567890", format: "ean_13" })).toEqual({ kind: "ignored", reason: "bad-check-digit" });
  });

  it("reads a bar code whose check digit is wrong as nothing: the camera keeps looking", () => {
    const hit = decodeFrame(barsFrame(eanModules("8001234567890")));
    // Either the engine refuses it already (its own check) or the domain does; never a code.
    expect(hit === null || judgeScan(hit).kind === "ignored").toBe(true);
  });

  it("reduces a QR with a GS1 Digital Link, or a web address with a GTIN inside, to the GTIN", () => {
    const link = decodeFrame(qrFrame(`https://id.example.test/01/0${EAN13}/10/LOT7`));
    expect(link).not.toBeNull();
    expect(judgeScan(link as ScanHit)).toEqual({ kind: "gtin", gtin: EAN13 });
    const url = decodeFrame(qrFrame(`https://shop.example.test/p?gtin=${EAN13}&utm=x`));
    expect(judgeScan(url as ScanHit)).toEqual({ kind: "gtin", gtin: EAN13 });
  });

  it("ignores a QR that is not a product (a web address without a GTIN, plain text)", () => {
    expect(judgeScan(decodeFrame(qrFrame("https://example.test/menu")) as ScanHit)).toEqual({ kind: "ignored", reason: "not-a-code" });
    expect(judgeScan({ text: "hello", format: "qr_code" })).toEqual({ kind: "ignored", reason: "not-a-code" });
  });

  it("reads a UPC-E only when the engine says it is one (the same eight digits can be an EAN-8)", () => {
    expect(judgeScan({ text: "04252614", format: "upc_e" })).toEqual({ kind: "gtin", gtin: "0042100005264" });
    expect(judgeScan({ text: "04252614", format: "ean_8" }).kind).toBe("ignored");
  });
});

describe("choosing the engine", () => {
  const native = (formats: readonly string[], found: () => Promise<{ rawValue: string; format: string }[]>): NativeDetectorConstructor =>
    class {
      static getSupportedFormats = async () => formats;
      detect = found;
    } as unknown as NativeDetectorConstructor;

  // jsdom has no ImageData, which the native detector is given; a minimal one is enough for these tests.
  globalThis.ImageData ??= class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  } as unknown as typeof ImageData;

  const frame = barsFrame(eanModules(EAN13));

  it("uses the browser's own detector when it reads the retail formats, and downloads nothing else", async () => {
    let loaded = 0;
    const decoder = await createFrameDecoder({
      native: native(["ean_13", "ean_8", "qr_code", "code_39"], async () => [{ rawValue: EAN13, format: "ean_13" }]),
      loadJavascript: async () => {
        loaded++;
        return decodeFrame;
      },
    });
    expect(decoder.engine).toBe("native");
    expect(await decoder.decode(frame)).toEqual({ text: EAN13, format: "ean_13" });
    expect(loaded).toBe(0);
  });

  it("falls back to the JavaScript decoder when there is no detector, or it does not read EAN-13", async () => {
    expect((await createFrameDecoder({})).engine).toBe("javascript");
    expect((await createFrameDecoder({ native: native(["qr_code"], async () => []) })).engine).toBe("javascript");
    const decoder = await createFrameDecoder({});
    expect((await decoder.decode(frame))?.text).toBe(EAN13);
  });

  it("switches to the JavaScript decoder for good when the native one fails while scanning", async () => {
    const decoder = await createFrameDecoder({
      native: native(["ean_13"], async () => {
        throw new Error("detector crashed");
      }),
    });
    expect((await decoder.decode(frame))?.text).toBe(EAN13);
  });
});
