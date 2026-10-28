import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { movingAverage } from "./checkin";
import {
  DOMS_SCALE,
  createDailyWellness,
  mergeWellness,
  provenanceOf,
  wellnessAverage,
  wellnessSeries,
  type DailyWellness,
  type DailyWellnessInput,
} from "./wellness";

const D = (s: string): IsoDate => s as IsoDate;

function make(input: DailyWellnessInput): DailyWellness {
  const r = createDailyWellness(input);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const day = (n: number): IsoDate => D(`2026-03-${String(n).padStart(2, "0")}`);

describe("createDailyWellness", () => {
  it("accepts an empty day: everything is optional and nothing becomes zero", () => {
    const w = make({ id: "w1", day: D("2026-03-01") });
    expect(Object.keys(w).sort()).toEqual(["day", "id"]);
  });

  it("derives provenance from the source", () => {
    expect(provenanceOf("user")).toBe("user");
    expect(provenanceOf("intervals")).toBe("measured");
    expect(provenanceOf("device")).toBe("measured");
    const w = make({
      id: "w1",
      day: D("2026-03-01"),
      restingHeartRate: { value: 52, source: "intervals" },
      waterMl: { value: 1500, source: "user" },
    });
    expect(w.restingHeartRate?.provenance).toBe("measured");
    expect(w.waterMl?.provenance).toBe("user");
  });

  it("keeps HRV in the measure the source declares and refuses an HRV without one", () => {
    const w = make({ id: "w", day: D("2026-03-01"), hrv: { value: 61.5, source: "device", method: "rmssd" } });
    expect(w.hrv).toEqual({ value: 61.5, source: "device", provenance: "measured", method: "rmssd" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), hrv: { value: 61, source: "device" } })).toEqual({ ok: false, error: "invalid-method" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: 50, source: "user", method: "rmssd" } })).toEqual({ ok: false, error: "invalid-method" });
  });

  it("DOMS scale is 0..10 whole numbers", () => {
    expect(DOMS_SCALE).toEqual({ min: 0, max: 10 });
    const doms = (value: number) => createDailyWellness({ id: "w", day: D("2026-03-01"), doms: { value, source: "user" } });
    expect(doms(0).ok).toBe(true);
    expect(doms(10).ok).toBe(true);
    expect(doms(11)).toEqual({ ok: false, error: "invalid-value" });
    expect(doms(-1)).toEqual({ ok: false, error: "invalid-value" });
    expect(doms(2.5)).toEqual({ ok: false, error: "invalid-value" });
  });

  it("journal fields are 1..5 whole numbers, user only", () => {
    const f = (value: number) => createDailyWellness({ id: "w", day: D("2026-03-01"), mood: { value, source: "user" } });
    expect(f(1).ok && f(5).ok).toBe(true);
    expect(f(0)).toEqual({ ok: false, error: "invalid-value" });
    expect(f(6)).toEqual({ ok: false, error: "invalid-value" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), energy: { value: 3, source: "intervals" } })).toEqual({ ok: false, error: "user-only-field" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), doms: { value: 3, source: "device" } })).toEqual({ ok: false, error: "user-only-field" });
  });

  it("sleep is whole minutes, 0 is not a measurement; water may be 0", () => {
    const sleep = (value: number) => createDailyWellness({ id: "w", day: D("2026-03-01"), sleepMinutes: { value, source: "device" } });
    expect(sleep(450).ok).toBe(true);
    expect(sleep(0)).toEqual({ ok: false, error: "invalid-value" });
    expect(sleep(450.5)).toEqual({ ok: false, error: "invalid-value" });
    expect(sleep(1441)).toEqual({ ok: false, error: "invalid-value" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), waterMl: { value: 0, source: "user" } }).ok).toBe(true);
  });

  it("refuses bad ids, days, notes, NaN and unknown sources", () => {
    expect(createDailyWellness({ id: " ", day: D("2026-03-01") })).toEqual({ ok: false, error: "invalid-id" });
    expect(createDailyWellness({ id: "w", day: "2026-02-30" as IsoDate })).toEqual({ ok: false, error: "invalid-day" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), note: "x".repeat(141) })).toEqual({ ok: false, error: "invalid-note" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: Number.NaN, source: "user" } })).toEqual({ ok: false, error: "invalid-value" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: 50, source: "x" as "user" } })).toEqual({ ok: false, error: "invalid-source" });
  });

  it("an empty note is not recorded; a note is trimmed", () => {
    expect(make({ id: "w", day: D("2026-03-01"), note: "   " }).note).toBeUndefined();
    expect(make({ id: "w", day: D("2026-03-01"), note: " good day " }).note).toBe("good day");
  });

  it("an alternative is allowed only on a user value and only from a remote source", () => {
    const ok = make({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: 50, source: "user", alternative: { value: 48, source: "intervals" } } });
    expect(ok.restingHeartRate?.alternative).toEqual({ value: 48, source: "intervals", provenance: "measured" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: 50, source: "device", alternative: { value: 48, source: "intervals" } } })).toEqual({ ok: false, error: "invalid-alternative" });
    expect(createDailyWellness({ id: "w", day: D("2026-03-01"), restingHeartRate: { value: 50, source: "user", alternative: { value: 48, source: "user" } } })).toEqual({ ok: false, error: "invalid-alternative" });
  });
});

describe("mergeWellness", () => {
  const stored = make({
    id: "w1",
    day: D("2026-03-01"),
    restingHeartRate: { value: 52, source: "user" },
    sleepMinutes: { value: 400, source: "intervals" },
    mood: { value: 4, source: "user" },
    note: "tired",
  });
  const remote = make({
    id: "r1",
    day: D("2026-03-01"),
    restingHeartRate: { value: 49, source: "intervals" },
    sleepMinutes: { value: 430, source: "device" },
    hrv: { value: 70, source: "intervals", method: "unspecified" },
  });

  it("never overwrites a typed value: the remote one stays visible as an alternative", () => {
    const m = merge(stored, remote);
    expect(m.restingHeartRate).toEqual({ value: 52, source: "user", provenance: "user", alternative: { value: 49, source: "intervals", provenance: "measured" } });
  });

  it("a newer remote value replaces an older remote one; a missing one is filled", () => {
    const m = merge(stored, remote);
    expect(m.sleepMinutes).toEqual({ value: 430, source: "device", provenance: "measured" });
    expect(m.hrv).toEqual({ value: 70, source: "intervals", provenance: "measured", method: "unspecified" });
  });

  it("keeps the note and the journal, and the id of the stored entry", () => {
    const m = merge(stored, remote);
    expect(m.id).toBe("w1");
    expect(m.note).toBe("tired");
    expect(m.mood?.value).toBe(4);
  });

  it("is idempotent", () => {
    const once = merge(stored, remote);
    expect(merge(once, remote)).toEqual(once);
  });

  it("drops the alternative when the remote now agrees; keeps it when the remote says nothing", () => {
    const once = merge(stored, remote);
    const agree = make({ id: "r", day: D("2026-03-01"), restingHeartRate: { value: 52, source: "intervals" } });
    expect(merge(once, agree).restingHeartRate).toEqual({ value: 52, source: "user", provenance: "user" });
    const silent = make({ id: "r", day: D("2026-03-01") });
    expect(merge(once, silent)).toEqual(once);
  });

  it("an HRV of another measure is an alternative, never compared nor converted", () => {
    const mine = make({ id: "w", day: D("2026-03-01"), hrv: { value: 60, source: "user", method: "rmssd" } });
    const theirs = make({ id: "r", day: D("2026-03-01"), hrv: { value: 60, source: "intervals", method: "sdnn" } });
    expect(merge(mine, theirs).hrv?.alternative).toEqual({ value: 60, source: "intervals", provenance: "measured", method: "sdnn" });
  });

  it("refuses another day and a remote entry that carries user values", () => {
    expect(mergeWellness(stored, make({ id: "r", day: D("2026-03-02") }))).toEqual({ ok: false, error: "day-mismatch" });
    expect(mergeWellness(stored, make({ id: "r", day: D("2026-03-01"), waterMl: { value: 500, source: "user" } }))).toEqual({ ok: false, error: "remote-not-remote" });
    expect(mergeWellness(stored, make({ id: "r", day: D("2026-03-01"), mood: { value: 2, source: "user" } }))).toEqual({ ok: false, error: "remote-not-remote" });
  });

  it("property: the typed value survives any remote entry", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 300 }), fc.integer({ min: 1, max: 300 }), fc.constantFrom("intervals", "device"), (typed, other, src) => {
        const a = make({ id: "a", day: D("2026-03-01"), restingHeartRate: { value: typed, source: "user" } });
        const b = make({ id: "b", day: D("2026-03-01"), restingHeartRate: { value: other, source: src } });
        const m = merge(a, b);
        expect(m.restingHeartRate?.value).toBe(typed);
        expect(m.restingHeartRate?.source).toBe("user");
        expect(m.restingHeartRate?.alternative?.value).toBe(typed === other ? undefined : other);
      }),
    );
  });

  function merge(a: DailyWellness, b: DailyWellness): DailyWellness {
    const r = mergeWellness(a, b);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  }
});

describe("wellnessSeries and wellnessAverage", () => {
  const entries = [
    make({ id: "3", day: day(3), restingHeartRate: { value: 54, source: "user" }, hrv: { value: 60, source: "device", method: "rmssd" } }),
    make({ id: "1", day: day(1), restingHeartRate: { value: 50, source: "intervals" }, hrv: { value: 40, source: "device", method: "sdnn" } }),
    make({ id: "2", day: day(2), waterMl: { value: 0, source: "user" } }),
  ];

  it("is ordered by day, null for a day without the field, 0 stays 0", () => {
    const s = wellnessSeries(entries, "restingHeartRate", day(1), day(4));
    expect(s.ok && s.value.map((p) => p.value)).toEqual([50, null, 54, null]);
    const w = wellnessSeries(entries, "waterMl", day(1), day(3));
    expect(w.ok && w.value.map((p) => p.value)).toEqual([null, 0, null]);
    expect(s.ok && s.value[0]?.source).toBe("intervals");
  });

  it("the last entry in input order wins on a day", () => {
    const dup = [...entries, make({ id: "x", day: day(1), restingHeartRate: { value: 99, source: "user" } })];
    const s = wellnessSeries(dup, "restingHeartRate", day(1), day(1));
    expect(s.ok && s.value[0]?.value).toBe(99);
  });

  it("an HRV series needs a measure and never mixes two", () => {
    expect(wellnessSeries(entries, "hrv", day(1), day(3))).toEqual({ ok: false, error: "hrv-method-required" });
    const s = wellnessSeries(entries, "hrv", day(1), day(3), { hrvMethod: "rmssd" });
    expect(s.ok && s.value.map((p) => p.value)).toEqual([null, null, 60]);
  });

  it("refuses bad ranges", () => {
    expect(wellnessSeries(entries, "waterMl", day(3), day(1))).toEqual({ ok: false, error: "invalid-window" });
    expect(wellnessSeries(entries, "waterMl", "nope" as IsoDate, day(1))).toEqual({ ok: false, error: "invalid-day" });
  });

  it("the average is exactly the moving average of the check-in, computed two ways", () => {
    const avg = wellnessAverage(entries, "restingHeartRate", day(1), day(4), 3);
    expect(avg.ok).toBe(true);
    if (!avg.ok) return;
    const direct = movingAverage(
      [
        { day: day(1), weightKg: 50 },
        { day: day(2), weightKg: null },
        { day: day(3), weightKg: 54 },
        { day: day(4), weightKg: null },
      ],
      3,
    );
    expect(direct.ok && avg.value).toEqual(direct.ok ? direct.value : null);
    expect(avg.value.map((p) => p.average)).toEqual([50, 50, 52, 54]);
    expect(avg.value[3]?.coverage).toBeCloseTo(1 / 3, 10);
    expect(wellnessAverage(entries, "restingHeartRate", day(1), day(4), 0)).toEqual({ ok: false, error: "invalid-window" });
  });
});
