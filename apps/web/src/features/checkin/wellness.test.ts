import { createDailySteps, createDailyWellness, type DailyWellness, type IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { buildWellness, EMPTY_WELLNESS, keepsAHabit, parseSteps, planSteps, stepWellness, wellnessValuesFor } from "./wellness";

const DAY = "2026-11-04" as IsoDate;

function stored(input: Parameters<typeof createDailyWellness>[0]): DailyWellness {
  const made = createDailyWellness(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe("buildWellness", () => {
  it("turns hours into whole minutes and keeps empty fields out (null is not 0)", () => {
    const built = buildWellness("w1", DAY, { ...EMPTY_WELLNESS, sleepMinutes: "7,5", restingHeartRate: "52" }, undefined);
    expect(built).toMatchObject({ ok: true, changed: true });
    if (!built.ok || built.input === null) throw new Error("expected input");
    // 7,5 h = 450 min, written by hand; the other fields are simply absent.
    expect(built.input.sleepMinutes).toEqual({ value: 450, source: "user" });
    expect(built.input.restingHeartRate).toEqual({ value: 52, source: "user" });
    expect(built.input.waterMl).toBeUndefined();
    expect(built.input.doms).toBeUndefined();
  });

  it("the old overall soreness is not typed here any more and survives a Check-in save untouched (SNW-2806)", () => {
    const before = createDailyWellness({ id: "w1", day: DAY, doms: { value: 6, source: "user" }, restingHeartRate: { value: 50, source: "user" } });
    if (!before.ok) throw new Error(before.error);
    const built = buildWellness("w1", DAY, { ...EMPTY_WELLNESS, restingHeartRate: "52" }, before.value);
    if (!built.ok || built.input === null) throw new Error("expected input");
    expect(built.input.doms).toEqual({ value: 6, source: "user" });
    expect(built.input.restingHeartRate).toEqual({ value: 52, source: "user" });
    // A day that holds only the old reading is still a day with something recorded: a save does not drop it.
    const only = createDailyWellness({ id: "w2", day: DAY, doms: { value: 3, source: "user" } });
    if (!only.ok) throw new Error(only.error);
    expect(buildWellness("w2", DAY, EMPTY_WELLNESS, only.value)).toMatchObject({ ok: true, changed: false });
  });

  it("an all-empty day is nothing recorded", () => {
    expect(buildWellness("w1", DAY, EMPTY_WELLNESS, undefined)).toEqual({ ok: true, input: null, changed: false });
  });

  it("refuses values outside the field's bounds and says which field", () => {
    const built = buildWellness("w1", DAY, { ...EMPTY_WELLNESS, waterMl: "30000", restingHeartRate: "abc" }, undefined);
    expect(built).toEqual({ ok: false, errors: { waterMl: "errWellness", restingHeartRate: "errWellness" } });
  });

  it("zero water is a value, an empty field is not", () => {
    const built = buildWellness("w1", DAY, { ...EMPTY_WELLNESS, waterMl: "0" }, undefined);
    if (!built.ok || built.input === null) throw new Error("expected input");
    expect(built.input.waterMl).toEqual({ value: 0, source: "user" });
  });

  it("a device value left untouched stays the device's; a different typed value keeps the device's as alternative", () => {
    const before = stored({ id: "w1", day: DAY, restingHeartRate: { value: 50, source: "intervals" }, sleepMinutes: { value: 420, source: "intervals" } });
    const untouched = buildWellness("w1", DAY, wellnessValuesFor(before, "it"), before);
    expect(untouched).toMatchObject({ ok: true, changed: false });
    if (!untouched.ok || untouched.input === null) throw new Error("expected input");
    expect(untouched.input.restingHeartRate).toMatchObject({ value: 50, source: "intervals" });

    const edited = buildWellness("w1", DAY, { ...wellnessValuesFor(before, "it"), restingHeartRate: "54" }, before);
    if (!edited.ok || edited.input === null) throw new Error("expected input");
    expect(edited.input.restingHeartRate).toEqual({ value: 54, source: "user", alternative: { value: 50, source: "intervals" } });
    expect(edited.input.sleepMinutes).toMatchObject({ value: 420, source: "intervals" });
  });

  it("clearing a typed value removes it; clearing a device value does not", () => {
    const before = stored({ id: "w1", day: DAY, restingHeartRate: { value: 50, source: "user" }, waterMl: { value: 1500, source: "user" } });
    const built = buildWellness("w1", DAY, { ...wellnessValuesFor(before, "it"), restingHeartRate: "" }, before);
    if (!built.ok || built.input === null) throw new Error("expected input");
    expect(built.changed).toBe(true);
    expect(built.input.restingHeartRate).toBeUndefined();
    expect(built.input.waterMl).toMatchObject({ value: 1500 });
    const cleared = buildWellness("w1", DAY, { ...wellnessValuesFor(before, "it"), restingHeartRate: "", waterMl: "" }, before);
    expect(cleared).toEqual({ ok: true, input: null, changed: true });
  });

  it("shows sleep in hours and round-trips minutes that are not whole quarters", () => {
    const before = stored({ id: "w1", day: DAY, sleepMinutes: { value: 440, source: "user" } });
    expect(wellnessValuesFor(before, "it").sleepMinutes).toBe("7,33");
    // 7,33 h = 439.8 min -> 440: re-saving an unchanged field does not rewrite the record.
    expect(buildWellness("w1", DAY, wellnessValuesFor(before, "it"), before)).toMatchObject({ ok: true, changed: false });
  });
});

describe("stepWellness", () => {
  it("moves a typed value by the step of its field and keeps the decimal comma of the language", () => {
    expect(stepWellness("sleepMinutes", "7,5", 1, "it")).toBe("7,75");
    expect(stepWellness("sleepMinutes", "7.5", -1, "en")).toBe("7.25");
    expect(stepWellness("restingHeartRate", "52", 1, "it")).toBe("53");
    expect(stepWellness("waterMl", "500", 1, "it")).toBe("750");
  });
  it("does not invent a number from «not recorded»: an empty field steps from the last value, and only water starts at nothing", () => {
    expect(stepWellness("restingHeartRate", "", 1, "it")).toBeNull();
    expect(stepWellness("restingHeartRate", "", 1, "it", "50")).toBe("51");
    expect(stepWellness("waterMl", "", 1, "it")).toBe("250");
    expect(stepWellness("hrv", "abc", 1, "it", "40")).toBeNull();
  });
  it("stops at what the field accepts instead of writing an invalid value", () => {
    expect(stepWellness("waterMl", "0", -1, "it")).toBeNull();
    expect(stepWellness("sleepMinutes", "0", -1, "it")).toBeNull();
  });
});

describe("typed steps (SNW-660)", () => {
  it("parses whole counts, with thousands separators, and refuses the rest", () => {
    expect(parseSteps("")).toBeNull();
    expect(parseSteps("8123")).toBe(8123);
    expect(parseSteps("8.123")).toBe(8123);
    expect(parseSteps("8 123")).toBe(8123);
    expect(parseSteps("1,5")).toBe("bad");
    expect(parseSteps("0")).toBe("bad");
    expect(parseSteps("999999")).toBe("bad");
    expect(parseSteps("abc")).toBe("bad");
  });

  it("plans: writes a typed total, leaves a device total alone, removes only a typed one when cleared", () => {
    const day = "2026-03-01" as IsoDate;
    const id = () => "new";
    const device = createDailySteps({ id: "d", day, steps: 9000 });
    const typed = createDailySteps({ id: "t", day, steps: 4000, source: "user" });
    if (!device.ok || !typed.ok) throw new Error("fixture");
    expect(planSteps(day, "5000", undefined, id)).toMatchObject({ kind: "put", data: { id: "new", steps: 5000, source: "user" } });
    expect(planSteps(day, "5000", typed.value, id)).toMatchObject({ kind: "put", data: { id: "t", steps: 5000 } });
    expect(planSteps(day, "4000", typed.value, id)).toEqual({ kind: "none" });
    expect(planSteps(day, "", typed.value, id)).toEqual({ kind: "remove", before: typed.value });
    expect(planSteps(day, "", undefined, id)).toEqual({ kind: "none" });
    expect(planSteps(day, "123", device.value, id)).toEqual({ kind: "none" });
    expect(planSteps(day, "x", undefined, id)).toEqual({ kind: "bad" });
  });
});

describe("keepsAHabit", () => {
  const entry = (day: string, source: "user" | "device"): DailyWellness => {
    const made = createDailyWellness({ id: `w-${day}`, day: day as IsoDate, sleepMinutes: { value: 420, source } });
    if (!made.ok) throw new Error("fixture");
    return made.value;
  };
  const byDay = (...entries: DailyWellness[]) => new Map(entries.map((e) => [e.day, e]));

  it("is true when the person typed a reading in the last three days", () => {
    expect(keepsAHabit(byDay(entry("2026-11-09", "user")), "2026-11-12" as IsoDate, 3)).toBe(true);
  });

  it("is false when the last reading is older, is the day itself, or came from a device", () => {
    expect(keepsAHabit(byDay(entry("2026-11-08", "user")), "2026-11-12" as IsoDate, 3)).toBe(false);
    expect(keepsAHabit(byDay(entry("2026-11-12", "user")), "2026-11-12" as IsoDate, 3)).toBe(false);
    expect(keepsAHabit(byDay(entry("2026-11-11", "device")), "2026-11-12" as IsoDate, 3)).toBe(false);
  });
});
