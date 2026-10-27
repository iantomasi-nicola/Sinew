import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareHlc, encodeHlc, HlcClock, type Hlc } from "../src/hlc";

const node = fc.stringMatching(/^[0-9a-z-]{1,8}$/);
const hlc: fc.Arbitrary<Hlc> = fc.record({
  wall: fc.integer({ min: 0, max: 4_000_000_000_000 }),
  counter: fc.integer({ min: 0, max: 999_999 }),
  node,
});
const physical = fc.integer({ min: 1_700_000_000_000, max: 1_900_000_000_000 });

describe("HLC", () => {
  it("text encoding sorts exactly like compareHlc", () => {
    fc.assert(
      fc.property(hlc, hlc, (a, b) => {
        const ea = encodeHlc(a);
        const eb = encodeHlc(b);
        const textOrder = ea < eb ? -1 : ea > eb ? 1 : 0;
        expect(textOrder).toBe(compareHlc(a, b));
      }),
    );
  });

  it("is a total order: distinct stamps never compare equal", () => {
    fc.assert(
      fc.property(hlc, hlc, (a, b) => {
        const equal = a.wall === b.wall && a.counter === b.counter && a.node === b.node;
        expect(compareHlc(a, b) === 0).toBe(equal);
        expect(Math.sign(compareHlc(a, b))).toBe(-Math.sign(compareHlc(b, a)));
      }),
    );
  });

  it("local stamps strictly increase even when the physical clock goes backwards", () => {
    fc.assert(
      fc.property(fc.array(physical, { minLength: 2, maxLength: 50 }), (times) => {
        const clock = new HlcClock("a");
        const stamps = times.map((t) => clock.tick(t));
        for (let i = 1; i < stamps.length; i++) {
          const prev = stamps[i - 1];
          const cur = stamps[i];
          if (prev === undefined || cur === undefined) throw new Error("unreachable");
          expect(compareHlc(prev, cur)).toBeLessThan(0);
        }
      }),
    );
  });

  it("a stamp issued after observing a remote stamp orders after it", () => {
    fc.assert(
      fc.property(physical, hlc, physical, (t0, remote, t1) => {
        const clock = new HlcClock("a");
        clock.tick(t0);
        clock.observe(remote, t1);
        expect(compareHlc(clock.tick(t1), remote)).toBeGreaterThan(0);
      }),
    );
  });

  it("rolls over to the next millisecond when the counter is exhausted", () => {
    const clock = new HlcClock("a");
    clock.observe({ wall: 1_700_000_000_000, counter: 999_999, node: "b" }, 1_700_000_000_000);
    const stamp = clock.tick(1_700_000_000_000);
    expect(compareHlc(stamp, { wall: 1_700_000_000_000, counter: 999_999, node: "b" })).toBeGreaterThan(0);
    expect(() => encodeHlc(stamp)).not.toThrow();
    const again = clock.tick(1_700_000_000_000);
    expect(compareHlc(again, stamp)).toBeGreaterThan(0);
  });

  it("refuses values that would break the text order", () => {
    expect(() => encodeHlc({ wall: -1, counter: 0, node: "a" })).toThrow(RangeError);
    expect(() => encodeHlc({ wall: 0, counter: 1_000_000, node: "a" })).toThrow(RangeError);
    expect(() => encodeHlc({ wall: 0, counter: 0, node: "A:b" })).toThrow(RangeError);
  });
});
