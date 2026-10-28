import { gtinFromScan, type ScanError } from "@sinew/domain";

/*
  Reading a code from a camera picture, on the device and offline. Two engines behind one interface:
    - the browser's own `BarcodeDetector` (Chrome on Android, the Pixel): fast, nothing to download;
    - a JavaScript decoder loaded on demand (Safari on the iPad, Firefox, desktop Chrome on Linux).
  A code is accepted only if the domain turns it into a valid GTIN (check digit included): a QR with a GS1 Digital Link
  or a web address with a GTIN inside is reduced to the GTIN; any other text is not a product.
*/

/** A picture as RGBA pixels, the shape of `ImageData`. */
export interface Frame {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** What an engine read, before the domain has judged it. */
export interface ScanHit {
  readonly text: string;
  /** The symbology in the browser's spelling: "ean_13", "upc_e", "qr_code"… */
  readonly format: string;
}

export interface FrameDecoder {
  readonly engine: "native" | "javascript";
  /** The first code in the picture, or `null`. Never throws. */
  decode(frame: Frame): Promise<ScanHit | null>;
}

/** The part of the browser's `BarcodeDetector` this file uses. */
export interface NativeDetector {
  detect(image: ImageData): Promise<readonly { readonly rawValue: string; readonly format: string }[]>;
}
export interface NativeDetectorConstructor {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<readonly string[]>;
}

const WANTED = ["ean_13", "ean_8", "upc_a", "upc_e", "itf", "qr_code"] as const;

export interface DecoderDeps {
  /** `globalThis.BarcodeDetector` in a browser that has it. */
  readonly native?: NativeDetectorConstructor | undefined;
  /** Loads the JavaScript decoder (a separate chunk). */
  readonly loadJavascript?: () => Promise<(frame: Frame) => ScanHit | null>;
}

const loadZxing = async (): Promise<(frame: Frame) => ScanHit | null> => (await import("./zxing-decode")).decodeFrame;

/** The best engine this browser has; if the native one fails while scanning, the JavaScript one takes over. */
export async function createFrameDecoder(deps: DecoderDeps = {}): Promise<FrameDecoder> {
  const load = deps.loadJavascript ?? loadZxing;
  let fallback: ((frame: Frame) => ScanHit | null) | null = null;
  const javascript = async (): Promise<(frame: Frame) => ScanHit | null> => (fallback ??= await load());

  const Native = deps.native;
  if (Native !== undefined) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = WANTED.filter((f) => supported.includes(f));
      if (formats.includes("ean_13")) {
        const detector = new Native({ formats });
        let broken = false;
        return {
          engine: "native",
          async decode(frame) {
            if (!broken) {
              try {
                const found = await detector.detect(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height));
                const first = found[0];
                return first === undefined ? null : { text: first.rawValue, format: first.format };
              } catch {
                broken = true;
              }
            }
            return (await javascript())(frame);
          },
        };
      }
    } catch {
      // The browser has the detector but cannot use it: fall through to the JavaScript decoder.
    }
  }
  const decode = await javascript();
  return { engine: "javascript", decode: async (frame) => decode(frame) };
}

export type ScanVerdict = { readonly kind: "gtin"; readonly gtin: string } | { readonly kind: "ignored"; readonly reason: ScanError };

/** Is what the engine read a product code? Not a valid one is ignored (the camera keeps looking), with the reason. */
export function judgeScan(hit: ScanHit): ScanVerdict {
  const gtin = gtinFromScan(hit.text, hit.format);
  return gtin.ok ? { kind: "gtin", gtin: gtin.value } : { kind: "ignored", reason: gtin.error };
}

/** Pause between two pictures handed to the engine: enough to feel instant, light enough not to heat a phone. */
export const SCAN_INTERVAL_MS = 120;
