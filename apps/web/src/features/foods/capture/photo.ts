import { z } from "zod";

/** What a scan of a photo found (the text and symbology a decoder read), kept as given. */
export const ScanHitSchema = z.object({ text: z.string().max(2048), format: z.string().max(40) });

/** A photo ready to be sent: reduced and compressed on the device. Held in memory (or, while waiting for a connection, kept until it is sent). */
export const PreparedPhotoSchema = z.object({
  id: z.string().min(1).max(64),
  /** JPEG, base64. */
  base64: z.string().min(1).max(6_000_000),
  /** A tiny picture for the list, as a data address. */
  thumb: z.string().max(60_000),
  /** The code a decoder read in the picture on the device, if any. */
  scan: ScanHitSchema.nullable(),
});
export type PreparedPhoto = z.infer<typeof PreparedPhotoSchema>;
