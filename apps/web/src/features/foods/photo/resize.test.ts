import { MAX_PHOTO_BYTES } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { extensionOf, framedSize, NO_FRAME, shrinkToLimit, THUMB_QUALITIES, THUMB_SIDES } from "./resize";

const blob = (bytes: number): Blob => new Blob([new Uint8Array(bytes)], { type: "image/webp" });

describe("shrinkToLimit", () => {
  it("takes the first, best combination that fits and stops asking", async () => {
    const asked: string[] = [];
    const made = await shrinkToLimit(async (side, quality) => {
      asked.push(`${side}@${quality}`);
      return blob(side * quality * 800);
    });
    // 512*0.82*800 = 335 872 > 262 144 ; 512*0.68*800 = 278 528 > limit ; 512*0.52*800 = 212 992 fits
    expect(asked).toEqual(["512@0.82", "512@0.68", "512@0.52"]);
    expect(made.ok && made.value.size).toBe(Math.round(512 * 0.52 * 800));
    expect(made.ok && made.value.size <= MAX_PHOTO_BYTES).toBe(true);
  });

  it("goes down to smaller sides when quality alone is not enough", async () => {
    const made = await shrinkToLimit(async (side) => blob(side === 512 || side === 384 ? 300_000 : 40_000));
    expect(made.ok && made.value.size).toBe(40_000);
  });

  it("says too big when nothing fits, and unreadable when nothing could be written", async () => {
    const big = await shrinkToLimit(async () => blob(MAX_PHOTO_BYTES + 1));
    expect(big).toEqual({ ok: false, error: "too-big" });
    const none = await shrinkToLimit(async () => null);
    expect(none).toEqual({ ok: false, error: "unreadable" });
  });

  it("never accepts an empty result and tries every combination before giving up", async () => {
    let calls = 0;
    const made = await shrinkToLimit(async () => {
      calls += 1;
      return blob(0);
    });
    expect(made.ok).toBe(false);
    expect(calls).toBe(THUMB_SIDES.length * THUMB_QUALITIES.length);
  });

  it("names the file by the type that was written", () => {
    expect(extensionOf("image/webp")).toBe("webp");
    expect(extensionOf("image/jpeg")).toBe("jpg");
  });
});

describe("framedSize (rotation and square crop before the thumbnail, SNW-555)", () => {
  it("keeps the proportions without a frame", () => {
    expect(framedSize(400, 300, NO_FRAME)).toEqual({ width: 400, height: 300 });
  });

  it("swaps the sides for a quarter turn and keeps them for a half turn", () => {
    expect(framedSize(400, 300, { turns: 1, square: false })).toEqual({ width: 300, height: 400 });
    expect(framedSize(400, 300, { turns: 2, square: false })).toEqual({ width: 400, height: 300 });
    expect(framedSize(400, 300, { turns: 3, square: false })).toEqual({ width: 300, height: 400 });
  });

  it("crops to the shorter side, centred, whatever the turn", () => {
    expect(framedSize(400, 300, { turns: 0, square: true })).toEqual({ width: 300, height: 300 });
    expect(framedSize(400, 300, { turns: 1, square: true })).toEqual({ width: 300, height: 300 });
    expect(framedSize(200, 500, { turns: 0, square: true })).toEqual({ width: 200, height: 200 });
  });
});
