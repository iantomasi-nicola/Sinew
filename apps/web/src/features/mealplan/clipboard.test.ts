import { createPlanItem, type PlanItem } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { clipOf, dayClipOf, dayClipSize, pasteClip, pasteDayClip } from "./clipboard";

const MON = day("2026-11-02");
const TUE = day("2026-11-03");
const item = (n: number, d: typeof MON, slot: string, grams: number, locked = false): PlanItem =>
  must(createPlanItem({ id: uuid(n), day: d, slot, ref: { kind: "food", foodId: uuid(900), quantity: qty(grams, "g") }, locked }));
const PLAN = [item(1, MON, "lunch", 100), item(2, MON, "lunch", 50, true), item(3, MON, "dinner", 70)];

describe("meal clipboard", () => {
  it("copies the entries of one meal and nothing else; an empty meal is null, not an empty clip", () => {
    expect(clipOf(PLAN, { day: MON, slot: "lunch" })?.refs).toHaveLength(2);
    expect(clipOf(PLAN, { day: TUE, slot: "lunch" })).toBeNull();
  });

  it("pastes new, unlocked entries into another meal and leaves the source alone", () => {
    const clip = clipOf(PLAN, { day: MON, slot: "lunch" });
    if (clip === null) throw new Error("clip expected");
    const pasted = must(pasteClip(PLAN, clip, { day: TUE, slot: "snack" }, [uuid(10), uuid(11)]));
    expect(pasted).toHaveLength(5);
    const added = pasted.filter((i) => i.day === TUE);
    expect(added.map((i) => i.slot)).toEqual(["snack", "snack"]);
    expect(added.every((i) => i.locked !== true)).toBe(true);
    expect(pasted.filter((i) => i.day === MON)).toHaveLength(3);
  });

  it("refuses a paste without enough ids or with an id already in use", () => {
    const clip = clipOf(PLAN, { day: MON, slot: "lunch" });
    if (clip === null) throw new Error("clip expected");
    expect(pasteClip(PLAN, clip, { day: TUE, slot: "snack" }, [uuid(10)]).ok).toBe(false);
    expect(pasteClip(PLAN, clip, { day: TUE, slot: "snack" }, [uuid(1), uuid(11)]).ok).toBe(false);
  });
});

describe("day clipboard", () => {
  it("copies every meal of a day with its entries; an empty day is null", () => {
    const clip = dayClipOf(PLAN, MON);
    expect(clip?.meals.map((m) => [m.slot, m.refs.length])).toEqual([["lunch", 2], ["dinner", 1]]);
    expect(dayClipOf(PLAN, TUE)).toBeNull();
  });

  it("pastes into another day meal by meal, as new unlocked entries, leaving the source alone", () => {
    const clip = dayClipOf(PLAN, MON);
    if (clip === null) throw new Error("clip expected");
    const ids = [uuid(20), uuid(21), uuid(22)];
    expect(dayClipSize(clip)).toBe(3);
    const pasted = must(pasteDayClip(PLAN, clip, TUE, ids));
    const added = pasted.filter((i) => i.day === TUE);
    expect(added.map((i) => i.slot)).toEqual(["lunch", "lunch", "dinner"]);
    expect(added.every((i) => i.locked !== true)).toBe(true);
    expect(pasted.filter((i) => i.day === MON)).toHaveLength(3);
  });

  it("refuses a paste without enough ids", () => {
    const clip = dayClipOf(PLAN, MON);
    if (clip === null) throw new Error("clip expected");
    expect(pasteDayClip(PLAN, clip, TUE, [uuid(20)]).ok).toBe(false);
  });
});
