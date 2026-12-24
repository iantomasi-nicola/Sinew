import { describe, expect, it, vi } from "vitest";
import { createBrowserEnv } from "../features/foods/capture/browser";
import { thumbnailFromFile } from "../features/foods/photo/resize";
import { MAX_PHOTO_FILE_BYTES, MAX_TEXT_FILE_BYTES, readFileText } from "./file-limits";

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
