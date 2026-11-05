/*
  A photo sent to the AI is reduced on the device first: the long side at most 1600 px (a label stays legible), JPEG at
  about 0.8, a few hundred KB. A 12-megapixel original (several MB) would only make the request slow. Pure: the browser
  side hands in the function that writes the picture.
*/

/** The longest side of a picture sent to the AI. */
export const SEND_MAX_SIDE = 1600;
/** Where the first try is made, and the lowest quality ever used. */
export const SEND_QUALITIES = [0.8, 0.7, 0.6] as const;
/** The size a photo should stay under (the quality goes down a step at a time until it does). */
export const SEND_TARGET_BYTES = 400 * 1024;

/** The size of a picture scaled so that its long side is at most `max` (never enlarged). */
export function fitWithin(width: number, height: number, max: number = SEND_MAX_SIDE): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Writes the picture at a quality (0 to 1); `null` when it cannot. */
export type EncodeAt = (quality: number) => Promise<Blob | null>;

/** The first quality (from the best) whose result fits `maxBytes`; the smallest result if none does; `null` if nothing could be written. */
export async function encodeUnder(encode: EncodeAt, maxBytes: number = SEND_TARGET_BYTES): Promise<Blob | null> {
  let smallest: Blob | null = null;
  for (const quality of SEND_QUALITIES) {
    const blob = await encode(quality);
    if (blob === null || blob.size === 0) continue;
    if (blob.size <= maxBytes) return blob;
    if (smallest === null || blob.size < smallest.size) smallest = blob;
  }
  return smallest;
}
