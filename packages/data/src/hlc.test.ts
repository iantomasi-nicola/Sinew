import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareHlc, HlcClock, HLC_PATTERN } from "./hlc";
import { stamp } from "./test-support/fixtures";

const parts = fc.record({ wall: fc.integer({ min: 0, max: 10 ** 15 - 1 }), counter: fc.integer({ min: 0, max: 999_999 }), node: fc.constantFrom("a", "b", "dev-1", "z9") });
const structured = (a: { wall: number; counter: number; node: string }, b: { wall: number; counter: number; node: string }): number =>
  a.wall - b.wall || a.counter - b.counter || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0);

describe("HLC text form", () => {
  it("orders as text exactly as it orders as (wall, counter, node)", () => {
    fc.assert(
      fc.property(parts, parts, (a, b) => {
        const text = compareHlc(stamp(a.wall, a.counter, a.node), stamp(b.wall, b.counter, b.node));
        expect(Math.sign(text)).toBe(Math.sign(structured(a, b)));
      }),
    );
  });

  it("is fixed width: wall(15):counter(6):node", () => {
    expect(stamp(1, 2, "dev-a")).toBe("000000000000001:000002:dev-a");
    expect(HLC_PATTERN.test(stamp(1, 2, "dev-a"))).toBe(true);
  });
});

describe("HlcClock", () => {
  it("issues strictly increasing stamps even when the physical time stands still or goes back", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1_000, max: 1_100 }), { minLength: 1, maxLength: 60 }), (times) => {
        let now = 0;
        const clock = new HlcClock("dev-a", () => now);
        const issued = times.map((t) => {
          now = t;
          return clock.tick();
        });
        for (let i = 1; i < issued.length; i++) expect(compareHlc(issued[i] as string, issued[i - 1] as string)).toBe(1);
      }),
    );
  });

  it("orders local events after every stamp it has observed", () => {
    // A stamp at the very last millisecond with a nearly full counter would roll the clock past the 15-digit wall: that RangeError is
    // correct (found by a 200 000-run search, seed -812813820), so the walls here stop a few milliseconds short of the limit.
    const reachable = fc.record({ wall: fc.integer({ min: 0, max: 10 ** 15 - 10 }), counter: fc.integer({ min: 0, max: 999_999 }), node: fc.constantFrom("a", "b", "dev-1", "z9") });
    fc.assert(
      fc.property(fc.array(reachable, { minLength: 1, maxLength: 20 }), (seen) => {
        const clock = new HlcClock("dev-a", () => 5);
        let highest = "";
        for (const s of seen) {
          const text = stamp(s.wall, s.counter, s.node);
          clock.observe(text);
          if (compareHlc(text, highest) > 0) highest = text;
        }
        expect(compareHlc(clock.tick(), highest)).toBe(1);
      }),
    );
  });

  it("rolls a full counter over to the next millisecond and keeps the order strict", () => {
    const clock = new HlcClock("dev-a", () => 10);
    clock.observe(stamp(10, 999_998));
    const a = clock.tick();
    const b = clock.tick();
    expect(a).toBe(stamp(11, 0));
    expect(compareHlc(b, a)).toBe(1);
  });

  it("refuses a node id that would break the text order", () => {
    expect(() => new HlcClock("Dev:A", () => 1).tick()).toThrow(RangeError);
  });

  it("refuses to observe something that is not a stamp", () => {
    expect(() => new HlcClock("dev-a", () => 1).observe("nope")).toThrow(RangeError);
  });
});
