import { MEGABYTE, readTextUpTo } from "./read-text";

/** A backup of years, photos included, is some tens of megabytes; past this a file would only exhaust the memory of the page. */
export const MAX_TEXT_FILE_BYTES = 256 * MEGABYTE;
/** The largest photo that is decoded: a phone's best picture is 10-25 MB. */
export const MAX_PHOTO_FILE_BYTES = 50 * MEGABYTE;

/** The bytes as a one-chunk stream: reading them first (the file is already within the limit) needs nothing of `Blob.stream`. */
const streamOf = (bytes: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

/** A gzip file starts with these two bytes. */
async function isGzip(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return head[0] === 0x1f && head[1] === 0x8b;
}

/**
 * The text of a file the person chose. It fails, before reading anything, on a file larger than any backup. A compressed backup
 * (gzip, recognised by its first bytes, not by its name) is unpacked as it is read and refused as soon as it passes the same limit
 * unpacked: a small file that unpacks to gigabytes cannot fill the memory of the page.
 */
export async function readFileText(file: File, limit: number = MAX_TEXT_FILE_BYTES): Promise<string> {
  if (file.size > limit) throw new RangeError("file too large");
  if (!(await isGzip(file))) return file.text();
  const unpacked = new Response(streamOf(new Uint8Array(await file.arrayBuffer())).pipeThrough(new DecompressionStream("gzip")));
  const text = await readTextUpTo(unpacked, limit);
  if (text === null) throw new RangeError("file too large");
  return text;
}

/** The text as a gzip file (a backup is JSON and shrinks to about a fifth). */
export async function gzipText(text: string): Promise<Blob> {
  return new Response(streamOf(new TextEncoder().encode(text)).pipeThrough(new CompressionStream("gzip"))).blob();
}
