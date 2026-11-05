import { describe, expect, it } from "vitest";
import { encodeUnder, fitWithin, SEND_QUALITIES } from "./shrink";

const blobOf = (bytes: number): Blob => new Blob([new Uint8Array(bytes)]);

describe("reducing a photo before it is sent", () => {
  it("scales a 12-megapixel photo (4000 x 3000) to 1600 x 1200, keeping the proportions", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  });

  it("never enlarges a small picture and never returns a side of zero", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(10000, 1)).toEqual({ width: 1600, height: 1 });
  });

  it("keeps the first quality whose result is small enough, from the best", async () => {
    const asked: number[] = [];
    const sizes = new Map<number, number>([[0.8, 900_000], [0.7, 300_000], [0.6, 200_000]]);
    const blob = await encodeUnder(async (q) => {
      asked.push(q);
      return blobOf(sizes.get(q) ?? 1);
    }, 400 * 1024);
    expect(asked).toEqual([0.8, 0.7]);
    expect(blob?.size).toBe(300_000);
  });

  it("returns the smallest result when none fits, and null when nothing could be written", async () => {
    const sizes = new Map<number, number>([[0.8, 900_000], [0.7, 700_000], [0.6, 800_000]]);
    expect((await encodeUnder(async (q) => blobOf(sizes.get(q) ?? 1)))?.size).toBe(700_000);
    expect(await encodeUnder(async () => null)).toBeNull();
    expect(SEND_QUALITIES[0]).toBe(0.8);
  });
});
