import { MEGABYTE } from "./read-text";

/** A backup of years, photos included, is some tens of megabytes; past this a file would only exhaust the memory of the page. */
export const MAX_TEXT_FILE_BYTES = 256 * MEGABYTE;
/** The largest photo that is decoded: a phone's best picture is 10-25 MB. */
export const MAX_PHOTO_FILE_BYTES = 50 * MEGABYTE;

/** The text of a file the person chose. It fails, before reading anything, on a file larger than any backup. */
export async function readFileText(file: File): Promise<string> {
  if (file.size > MAX_TEXT_FILE_BYTES) throw new RangeError("file too large");
  return file.text();
}
