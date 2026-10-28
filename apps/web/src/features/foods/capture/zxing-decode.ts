import BarcodeFormat from "@zxing/library/esm/core/BarcodeFormat";
import BinaryBitmap from "@zxing/library/esm/core/BinaryBitmap";
import HybridBinarizer from "@zxing/library/esm/core/common/HybridBinarizer";
import DecodeHintType from "@zxing/library/esm/core/DecodeHintType";
import MultiFormatOneDReader from "@zxing/library/esm/core/oned/MultiFormatOneDReader";
import QRCodeReader from "@zxing/library/esm/core/qrcode/QRCodeReader";
import RGBLuminanceSource from "@zxing/library/esm/core/RGBLuminanceSource";
import type { Frame, ScanHit } from "./decode";

/*
  The decoder that works everywhere (a pure JavaScript port of ZXing), used where the browser has no BarcodeDetector.
  It is its own module because the screen loads it only when the camera opens: the first download does not carry it, and
  the service worker keeps it for offline use. Only the readers a food needs are imported (retail barcodes and QR), not
  the whole library.
*/

const FORMATS = [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.QR_CODE];

const hints = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, FORMATS],
  [DecodeHintType.TRY_HARDER, true],
]);
const oneD = new MultiFormatOneDReader(hints);
const qr = new QRCodeReader();

/** Grey levels from RGBA pixels (the usual weights, in integers). */
function luminance(frame: Frame): Uint8ClampedArray {
  const out = new Uint8ClampedArray(frame.width * frame.height);
  const { data } = frame;
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = ((data[p] ?? 0) * 306 + (data[p + 1] ?? 0) * 601 + (data[p + 2] ?? 0) * 117) >> 10;
  return out;
}

/** The first code found in the picture, or `null`. Never throws: an unreadable picture is just «nothing yet». */
export function decodeFrame(frame: Frame): ScanHit | null {
  if (frame.width < 1 || frame.height < 1 || frame.data.length < frame.width * frame.height * 4) return null;
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance(frame), frame.width, frame.height)));
  for (const reader of [oneD, qr]) {
    try {
      const result = reader.decode(bitmap, hints);
      return { text: result.getText(), format: (BarcodeFormat[result.getBarcodeFormat()] ?? "").toLowerCase() };
    } catch {
      // Not this kind of code (or not readable in this picture): try the next reader.
    }
    reader.reset();
  }
  return null;
}
