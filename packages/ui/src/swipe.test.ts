import { describe, expect, it } from "vitest";
import { axisOf, directionOf, follow, SWIPE_MIN } from "./swipe";

describe("swipe arithmetic", () => {
  it("decides nothing for a small movement, then the larger axis wins", () => {
    expect(axisOf(4, 6)).toBe("undecided");
    expect(axisOf(-30, 8)).toBe("swipe");
    expect(axisOf(5, 40)).toBe("scroll");
  });
  it("follows the finger towards the start only, never past the row", () => {
    expect(follow(40, 360, false)).toEqual({ offset: 0, progress: 0, armed: false });
    expect(follow(-30, 360, false).offset).toBe(-30);
    expect(follow(-900, 360, false).offset).toBe(-360);
  });
  it("arms at 35 % of the width, and at least at the minimum on a narrow row", () => {
    expect(follow(-125, 360, false).armed).toBe(false);
    expect(follow(-126, 360, false).armed).toBe(true);
    expect(follow(-(SWIPE_MIN - 1), 100, false).armed).toBe(false);
    expect(follow(-SWIPE_MIN, 100, false).armed).toBe(true);
  });
  it("mirrors in a right-to-left line", () => {
    expect(follow(130, 360, true)).toEqual({ offset: 130, progress: 1, armed: true });
    expect(follow(-130, 360, true).offset).toBe(0);
  });
  it("follows the finger towards the end for a row that offers a second action, and arms the same way", () => {
    expect(follow(-40, 360, false, "end")).toEqual({ offset: 0, progress: 0, armed: false });
    expect(follow(30, 360, false, "end").offset).toBe(30);
    expect(follow(900, 360, false, "end").offset).toBe(360);
    expect(follow(125, 360, false, "end").armed).toBe(false);
    expect(follow(126, 360, false, "end").armed).toBe(true);
    // right to left: the end is on the left
    expect(follow(-130, 360, true, "end")).toEqual({ offset: -130, progress: 1, armed: true });
    expect(follow(130, 360, true, "end").offset).toBe(0);
  });
  it("names the direction of a movement in the reading direction", () => {
    expect(directionOf(-5, false)).toBe("start");
    expect(directionOf(5, false)).toBe("end");
    expect(directionOf(5, true)).toBe("start");
    expect(directionOf(-5, true)).toBe("end");
    expect(directionOf(0, false)).toBeNull();
  });
});
