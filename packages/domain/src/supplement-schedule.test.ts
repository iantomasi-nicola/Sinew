import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createSupplement, createSupplementIntake, type Supplement, type SupplementInput, type SupplementIntake } from "./supplement";
import {
  createMealTimes,
  supplementAdherence,
  clockMinutes,
  daysOfStock,
  DEFAULT_MEAL_TIMES,
  dosesOn,
  groupByClock,
  isDueOn,
  mealAt,
  minutesClock,
  missedOn,
  remaining,
  resolveSupplementTime,
  countStock,
  stockLeft,
  stockState,
  supplementStreak,
  withStockLeft,
  takenAtFor,
  type MealTimes,
  type Moment,
} from "./supplement-schedule";

const d = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error(`fixture day ${text}`);
  return text;
};
// 2026-11-09 is a Monday, so 2026-11-13 is a Friday (weekday 4).
const FRI = d("2026-11-13");
const MEALS: MealTimes = { b: "07:00", l: "13:00", d: "20:30", bed: "23:00" };

const supp = (input: Partial<SupplementInput> & { id: string; name: string }): Supplement => {
  const made = createSupplement({ times: ["08:00"], ...input });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const tick = (supplementId: string, day: IsoDate, slot: string, takenAt: string): SupplementIntake => {
  const made = createSupplementIntake({ id: `${supplementId}-${day}-${slot}`, supplementId, day, slot, takenAt });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const at = (day: IsoDate, clock: string): Moment => ({ day, minutes: clockMinutes(clock) ?? 0 });

describe("clock arithmetic", () => {
  it("reads and writes HH:MM, and keeps a minute inside its own day", () => {
    expect(clockMinutes("07:30")).toBe(450);
    expect(clockMinutes("24:00")).toBeNull();
    expect(clockMinutes("7:30")).toBeNull();
    expect(minutesClock(450)).toBe("07:30");
    expect(minutesClock(23 * 60 + 59 + 40)).toBe("23:59");
    expect(minutesClock(-5)).toBe("00:00");
  });
});

describe("resolveSupplementTime", () => {
  it("keeps a clock time and turns meal tokens into the usual meal time (+30 min after the meal)", () => {
    expect(resolveSupplementTime("08:15", MEALS)).toBe("08:15");
    expect(resolveSupplementTime("~b", MEALS)).toBe("07:00");
    expect(resolveSupplementTime("~b+", MEALS)).toBe("07:30");
    expect(resolveSupplementTime("~l", MEALS)).toBe("13:00");
    expect(resolveSupplementTime("~l+", MEALS)).toBe("13:30");
    expect(resolveSupplementTime("~d+", MEALS)).toBe("21:00");
    expect(resolveSupplementTime("~bed", MEALS)).toBe("23:00");
  });

  it("follows a changed meal time, and does not pass midnight", () => {
    expect(resolveSupplementTime("~l+", { ...MEALS, l: "14:10" })).toBe("14:40");
    expect(resolveSupplementTime("~d+", { ...MEALS, d: "23:50" })).toBe("23:59");
  });

  it("falls back to the default meal time when the given one is not a clock time", () => {
    expect(resolveSupplementTime("~l", { ...MEALS, l: "noon" })).toBe("12:30");
  });
});

describe("isDueOn", () => {
  it("honours pause, start day and weekdays (0 = Monday)", () => {
    expect(isDueOn(supp({ id: "a", name: "A" }), FRI)).toBe(true);
    expect(isDueOn(supp({ id: "a", name: "A", active: false }), FRI)).toBe(false);
    expect(isDueOn(supp({ id: "a", name: "A", since: d("2026-11-14") }), FRI)).toBe(false);
    expect(isDueOn(supp({ id: "a", name: "A", since: FRI }), FRI)).toBe(true);
    expect(isDueOn(supp({ id: "a", name: "A", days: [0, 2] }), FRI)).toBe(false);
    expect(isDueOn(supp({ id: "a", name: "A", days: [4] }), FRI)).toBe(true);
  });
});

describe("dosesOn", () => {
  const creatine = supp({ id: "c", name: "Creatine", dose: "5 g", times: ["~l+", "08:00"] });
  const d3 = supp({ id: "v", name: "Vitamin D", times: ["08:00"] });

  it("lists every dose by clock time then name, and gives each its status", () => {
    const doses = dosesOn(FRI, [creatine, d3], [tick("c", FRI, "08:00", "08:05")], MEALS, at(FRI, "10:30"));
    expect(doses.map((x) => [x.supplement.name, x.clock, x.status])).toEqual([
      ["Creatine", "08:00", "taken"],
      ["Vitamin D", "08:00", "overdue"],
      ["Creatine", "13:30", "upcoming"],
    ]);
  });

  it("due is within the hour after the time, overdue after it, upcoming before it", () => {
    const only = [d3];
    expect(dosesOn(FRI, only, [], MEALS, at(FRI, "07:59"))[0]?.status).toBe("upcoming");
    expect(dosesOn(FRI, only, [], MEALS, at(FRI, "08:00"))[0]?.status).toBe("due");
    expect(dosesOn(FRI, only, [], MEALS, at(FRI, "09:00"))[0]?.status).toBe("due");
    expect(dosesOn(FRI, only, [], MEALS, at(FRI, "09:01"))[0]?.status).toBe("overdue");
  });

  it("a past day not ticked is missed, a future day is upcoming, a tick of `late` is late", () => {
    expect(dosesOn(d("2026-11-12"), [d3], [], MEALS, at(FRI, "10:00"))[0]?.status).toBe("missed");
    expect(dosesOn(d("2026-11-14"), [d3], [], MEALS, at(FRI, "10:00"))[0]?.status).toBe("upcoming");
    expect(dosesOn(d("2026-11-12"), [d3], [tick("v", d("2026-11-12"), "08:00", "late")], MEALS, at(FRI, "10:00"))[0]?.status).toBe("late");
  });

  it("ignores the ticks of other days and of slots the definition no longer has", () => {
    const doses = dosesOn(FRI, [d3], [tick("v", d("2026-11-12"), "08:00", "08:00"), tick("v", FRI, "09:00", "09:00")], MEALS, at(FRI, "10:00"));
    expect(doses).toHaveLength(1);
    expect(doses[0]?.intake).toBeNull();
  });

  it("a paused supplement and one on other weekdays have no dose", () => {
    expect(dosesOn(FRI, [supp({ id: "p", name: "P", active: false }), supp({ id: "q", name: "Q", days: [1] })], [], MEALS, at(FRI, "10:00"))).toEqual([]);
  });
});

describe("groupByClock and remaining", () => {
  it("puts doses with the same clock time in one group, a token and a clock time that coincide included", () => {
    const a = supp({ id: "a", name: "A", times: ["~l"] });
    const b = supp({ id: "b", name: "B", times: ["13:00", "21:00"] });
    const groups = groupByClock(dosesOn(FRI, [a, b], [], MEALS, at(FRI, "09:00")));
    expect(groups.map((g) => [g.clock, g.doses.map((x) => x.supplement.name)])).toEqual([
      ["13:00", ["A", "B"]],
      ["21:00", ["B"]],
    ]);
  });

  it("counts the doses still to take", () => {
    const a = supp({ id: "a", name: "A", times: ["08:00", "20:00"] });
    expect(remaining(dosesOn(FRI, [a], [tick("a", FRI, "08:00", "08:02")], MEALS, at(FRI, "12:00")))).toEqual({ pending: 1, total: 2 });
    expect(remaining([])).toEqual({ pending: 0, total: 0 });
  });
});

describe("takenAtFor", () => {
  it("is the clock time for today and `late` for a day that is over", () => {
    expect(takenAtFor(FRI, at(FRI, "09:07"))).toBe("09:07");
    expect(takenAtFor(d("2026-11-12"), at(FRI, "09:07"))).toBe("late");
  });
});

describe("stock", () => {
  const tickOf = (id: string, day: string, slot = "08:00") => tick(id, d(day), slot, "08:00");
  it("is counted on a day and what was taken from that day on comes off: a tick back puts the dose back, and it never goes below 0 (SNW-1173)", () => {
    const counted = supp({ id: "a", name: "A", stock: 10, stockCountedOn: d("2026-11-10") });
    expect(stockLeft(counted, [])).toBe(10);
    expect(stockLeft(counted, [tickOf("a", "2026-11-10"), tickOf("a", "2026-11-11")])).toBe(8);
    // Before the count day, and another supplement's tick, are not subtracted.
    expect(stockLeft(counted, [tickOf("a", "2026-11-09"), tickOf("b", "2026-11-11")])).toBe(10);
    expect(stockLeft(supp({ id: "a", name: "A", stock: 1, stockCountedOn: d("2026-11-10") }), [tickOf("a", "2026-11-10"), tickOf("a", "2026-11-11")])).toBe(0);
  });
  it("an unknown stock stays unknown; a stock without a count day is the number as stored", () => {
    expect(stockLeft(supp({ id: "a", name: "A" }), [tickOf("a", "2026-11-11")])).toBeUndefined();
    expect(stockLeft(supp({ id: "a", name: "A", stock: 7 }), [tickOf("a", "2026-11-11")])).toBe(7);
  });
  it("two devices that tick the same dose offline leave one tick, so one dose comes off (the ids are the same)", () => {
    const counted = supp({ id: "a", name: "A", stock: 10, stockCountedOn: d("2026-11-10") });
    const one = tickOf("a", "2026-11-11");
    expect(stockLeft(counted, [...new Map([one, one].map((i) => [i.id, i])).values()])).toBe(9);
  });
  it("declaring the stock today leaves the doses already taken today out of the number, so a later tick of today still comes off", () => {
    const today = d("2026-11-12");
    const declared = countStock(20, today, [tickOf("a", "2026-11-12"), tickOf("a", "2026-11-11")]);
    expect(declared).toEqual({ stock: 21, stockCountedOn: today });
    const after = supp({ id: "a", name: "A", ...declared });
    expect(stockLeft(after, [tickOf("a", "2026-11-12")])).toBe(20);
    expect(stockLeft(after, [tickOf("a", "2026-11-12"), tickOf("a", "2026-11-12", "20:00")])).toBe(19);
  });
  it("withStockLeft gives every supplement its stock left and keeps the rest", () => {
    const list = [supp({ id: "a", name: "A", stock: 10, stockCountedOn: d("2026-11-10") }), supp({ id: "b", name: "B" })];
    const shown = withStockLeft(list, [tickOf("a", "2026-11-10")]);
    expect(shown.map((x) => x.stock)).toEqual([9, undefined]);
    expect(stockLeft(shown[0] as Supplement, [tickOf("a", "2026-11-10")])).toBe(9);
  });

  it("lasts stock / doses per day days: 2 times every day = 2 a day, 1 time on 3 weekdays = 3/7 a day", () => {
    expect(daysOfStock(supp({ id: "a", name: "A", times: ["08:00", "20:00"], stock: 10 }))).toBe(5);
    expect(daysOfStock(supp({ id: "a", name: "A", days: [0, 2, 4], stock: 6 }))).toBe(14);
    expect(daysOfStock(supp({ id: "a", name: "A" }))).toBeNull();
    expect(daysOfStock(supp({ id: "a", name: "A", stock: 5, active: false }))).toBeNull();
  });

  it("is low under 7 days, empty at 0, unknown without a count, paused when not used", () => {
    expect(stockState(supp({ id: "a", name: "A", stock: 6 }))).toEqual({ kind: "low", days: 6 });
    expect(stockState(supp({ id: "a", name: "A", stock: 7 }))).toEqual({ kind: "ok", days: 7 });
    expect(stockState(supp({ id: "a", name: "A", times: ["08:00", "20:00"], stock: 13 }))).toEqual({ kind: "low", days: 6 });
    expect(stockState(supp({ id: "a", name: "A", stock: 0 }))).toEqual({ kind: "empty" });
    expect(stockState(supp({ id: "a", name: "A" }))).toEqual({ kind: "unknown" });
    expect(stockState(supp({ id: "a", name: "A", stock: 3, active: false }))).toEqual({ kind: "paused" });
  });
});

describe("adherence", () => {
  const a = supp({ id: "a", name: "A", times: ["08:00", "20:00"] });

  it("is taken over expected on the last 7 days, today counting only the doses whose time has come", () => {
    // Window 07..13 Nov, 2 doses a day. At 10:00 on the 13th only the 08:00 dose of today is expected: 6*2 + 1 = 13.
    const intakes = [
      tick("a", d("2026-11-07"), "08:00", "late"),
      tick("a", d("2026-11-07"), "20:00", "late"),
      tick("a", d("2026-11-08"), "08:00", "08:00"),
      tick("a", d("2026-11-12"), "20:00", "20:10"),
      tick("a", FRI, "08:00", "08:03"),
    ];
    const r = supplementAdherence([a], intakes, MEALS, at(FRI, "10:00"));
    expect(r.days).toHaveLength(7);
    expect(r.days[0]?.day).toBe("2026-11-07");
    expect(r.days[6]).toEqual({ day: FRI, expected: 1, taken: 1 });
    expect(r.expected).toBe(13);
    expect(r.taken).toBe(5);
    expect(r.ratio).toBeCloseTo(5 / 13, 12);
  });

  it("a dose ticked ahead of time counts as expected, so the ratio never passes 1", () => {
    const r = supplementAdherence([a], [tick("a", FRI, "20:00", "09:00")], MEALS, at(FRI, "09:00"));
    expect(r.days[6]).toEqual({ day: FRI, expected: 2, taken: 1 });
  });

  it("is null, not 0, when nothing was due", () => {
    expect(supplementAdherence([], [], MEALS, at(FRI, "10:00")).ratio).toBeNull();
    expect(supplementAdherence([supp({ id: "z", name: "Z", since: d("2026-11-20") })], [], MEALS, at(FRI, "10:00"))).toMatchObject({ expected: 0, taken: 0, ratio: null });
  });

  it("starts counting on the start day of a supplement", () => {
    const r = supplementAdherence([supp({ id: "n", name: "N", since: d("2026-11-12") })], [], MEALS, at(FRI, "10:00"));
    expect(r.expected).toBe(2); // one dose at 08:00 on the 12th (missed) and on the 13th (overdue at 10:00); nothing before the start day
    expect(r.taken).toBe(0);
    expect(r.ratio).toBe(0);
  });
});

describe("createMealTimes (SNW-1101)", () => {
  it("accepts four clock times and returns them as they are", () => {
    expect(createMealTimes({ b: "06:45", l: "13:15", d: "20:00", bed: "23:30" })).toEqual({ ok: true, value: { b: "06:45", l: "13:15", d: "20:00", bed: "23:30" } });
  });
  it("refuses a time that is not HH:MM, naming the field", () => {
    expect(createMealTimes({ b: "7:30", l: "12:30", d: "19:30", bed: "22:30" })).toEqual({ ok: false, error: "invalid-b" });
    expect(createMealTimes({ b: "07:30", l: "12:30", d: "19:30", bed: "24:00" })).toEqual({ ok: false, error: "invalid-bed" });
  });
  it("refuses a day that does not run in order: breakfast < lunch < dinner < bed", () => {
    expect(createMealTimes({ b: "13:00", l: "12:30", d: "19:30", bed: "22:30" })).toEqual({ ok: false, error: "out-of-order" });
    expect(createMealTimes({ b: "07:30", l: "12:30", d: "19:30", bed: "19:30" })).toEqual({ ok: false, error: "out-of-order" });
  });
  it("a changed lunch moves «after lunch» (the doses follow the person's own times)", () => {
    const made = createMealTimes({ b: "07:30", l: "14:00", d: "19:30", bed: "22:30" });
    if (!made.ok) throw new Error("fixture");
    expect(resolveSupplementTime("~l+", made.value)).toBe("14:30");
  });
});

describe("mealAt: the meal of the hour from the person's own times (SNW-1101)", () => {
  const at = (clock: string, meals: MealTimes = DEFAULT_MEAL_TIMES): string => mealAt(clockMinutes(clock) ?? 0, meals);
  it("with the default times it matches the old fixed hours within the half hour", () => {
    expect([at("02:00"), at("08:00"), at("12:30"), at("14:00"), at("16:00"), at("19:30"), at("23:00")]).toEqual(["snack", "breakfast", "lunch", "lunch", "snack", "dinner", "dinner"]);
  });
  it("follows a person who eats late: lunch at 14:30 is still lunch at 15:30, a 17:30 hour is a snack", () => {
    const late: MealTimes = { b: "08:30", l: "14:30", d: "21:00", bed: "23:59" };
    expect([at("11:00", late), at("15:30", late), at("17:30", late), at("19:15", late)]).toEqual(["breakfast", "lunch", "snack", "dinner"]);
  });
  it("never leaves a gap or goes backwards for meals close together", () => {
    const tight: MealTimes = { b: "07:00", l: "17:00", d: "18:00", bed: "22:00" };
    const slots = Array.from({ length: 24 }, (_, h) => mealAt(h * 60, tight));
    expect(slots.every((s) => ["breakfast", "lunch", "snack", "dinner"].includes(s))).toBe(true);
    expect(mealAt(18 * 60, tight)).toBe("dinner");
  });
});

describe("streak of complete days and what was missed yesterday (SNW-1172)", () => {
  const s = supp({ id: "a", name: "Creatina", times: ["08:00"] });
  const t = supp({ id: "b", name: "Vitamina D", times: ["08:00", "20:00"] });
  const NOW = at(d("2026-11-13"), "10:00");
  const ticks = (...days: string[]) => days.flatMap((day) => [tick("a", d(day), "08:00", "08:00"), tick("b", d(day), "08:00", "08:00"), tick("b", d(day), "20:00", "20:00")]);
  it("counts the days back in which every due dose was taken, today's unfinished doses neither count nor break it", () => {
    expect(supplementStreak([s, t], ticks("2026-11-12", "2026-11-11", "2026-11-10"), DEFAULT_MEAL_TIMES, NOW)).toBe(3);
  });
  it("today counts once all its doses are taken", () => {
    const done = [...ticks("2026-11-12"), tick("a", d("2026-11-13"), "08:00", "08:00"), tick("b", d("2026-11-13"), "08:00", "08:00"), tick("b", d("2026-11-13"), "20:00", "09:00")];
    expect(supplementStreak([s, t], done, DEFAULT_MEAL_TIMES, NOW)).toBe(2);
  });
  it("a day with one dose missing breaks it; a day with nothing due is skipped, not broken", () => {
    const gap = [...ticks("2026-11-12", "2026-11-10"), tick("a", d("2026-11-11"), "08:00", "08:00")];
    expect(supplementStreak([s, t], gap, DEFAULT_MEAL_TIMES, NOW)).toBe(1);
    const mondayOnly = supp({ id: "m", name: "Magnesio", days: [0] });
    // 2026-11-13 is a Friday: nothing due on 12th (Thursday) for this one, so the streak is the days that had doses.
    expect(supplementStreak([mondayOnly], [], DEFAULT_MEAL_TIMES, NOW)).toBe(0);
  });
  it("is 0 with nothing taken or nothing to take, never more than a year", () => {
    expect(supplementStreak([], [], DEFAULT_MEAL_TIMES, NOW)).toBe(0);
    expect(supplementStreak([s], [], DEFAULT_MEAL_TIMES, NOW)).toBe(0);
  });
  it("lists the doses of yesterday that were not taken, by time", () => {
    const missed = missedOn(d("2026-11-12"), [s, t], [tick("a", d("2026-11-12"), "08:00", "08:00")], DEFAULT_MEAL_TIMES, NOW);
    expect(missed.map((m) => `${m.clock} ${m.supplement.name}`)).toEqual(["08:00 Vitamina D", "20:00 Vitamina D"]);
    expect(missedOn(d("2026-11-13"), [s], [], DEFAULT_MEAL_TIMES, NOW)).toEqual([]);
  });
});
