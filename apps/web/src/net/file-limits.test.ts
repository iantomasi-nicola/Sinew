import { describe, expect, it, vi } from "vitest";
import { createBrowserEnv } from "../features/foods/capture/browser";
import { thumbnailFromFile } from "../features/foods/photo/resize";
import { MAX_PHOTO_FILE_BYTES, MAX_TEXT_FILE_BYTES, gzipText, readFileText } from "./file-limits";
import { MEGABYTE } from "./read-text";

/** A file that says it is `size` bytes long, without holding them. */
const fileOf = (size: number): File => Object.defineProperty(new File(["{}"], "x"), "size", { value: size });

describe("size of the files a person chooses", () => {
  it("a backup up to the limit is read, a larger one is refused before reading it", async () => {
    expect(await readFileText(fileOf(MAX_TEXT_FILE_BYTES))).toBe("{}");
    const huge = fileOf(MAX_TEXT_FILE_BYTES + 1);
    const text = vi.spyOn(huge, "text");
    await expect(readFileText(huge)).rejects.toThrow(RangeError);
    expect(text).not.toHaveBeenCalled();
  });

  it("a photo over the limit is never decoded, neither for the thumbnail nor for the AI", async () => {
    const decode = vi.fn(() => Promise.reject(new Error("decoded")));
    vi.stubGlobal("createImageBitmap", decode);
    const huge = fileOf(MAX_PHOTO_FILE_BYTES + 1);
    expect(await thumbnailFromFile(huge)).toEqual({ ok: false, error: "unreadable" });
    expect(await createBrowserEnv().preparePhoto(huge)).toEqual({ ok: false, error: "unreadable" });
    expect(decode).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("compressed backups (SNW-1021)", () => {
  const gzip = async (text: string): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await gzipText(text)).arrayBuffer());

  it("gzipText makes a file that readFileText reads back as the same text", async () => {
    const text = JSON.stringify({ a: "x".repeat(50_000) });
    const packed = await gzip(text);
    expect(packed.length).toBeLessThan(text.length / 10);
    expect(await readFileText(new File([packed], "b.json.gz"))).toBe(text);
  });

  it("a plain file is still read as it is", async () => {
    expect(await readFileText(new File(['{"a":1}'], "b.json"))).toBe('{"a":1}');
  });

  it("a compressed file that unpacks to more than the limit is refused, whatever its size", async () => {
    const bomb = await gzip("0".repeat(2 * MEGABYTE));
    await expect(readFileText(new File([bomb], "b.json.gz"), MEGABYTE)).rejects.toThrow(RangeError);
  });

  it("a damaged compressed file fails with an error, not a blank page", async () => {
    const bytes = await gzip("hello world hello world");
    bytes.fill(7, 12);
    await expect(readFileText(new File([bytes], "b.json.gz"))).rejects.toThrow();
  });
});
