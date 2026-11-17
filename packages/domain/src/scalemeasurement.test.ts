import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import {
  createScaleMeasurement,
  formatDecimal,
  impedanceRatio,
  protocolCheck,
  rawMean,
  rawSeries,
  shareCardModel,
  shareText,
  toWeighIn,
  type ProtocolOptions,
  type ScaleMeasurement,
  type ScaleMeasurementInput,
  type ShareInput,
  type ShareLabels,
} from "./scalemeasurement";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

const d = (s: string): IsoDate => s as IsoDate;

function make(over: Partial<ScaleMeasurementInput> = {}): ScaleMeasurement {
  return value(createScaleMeasurement({
    id: "m1",
    day: d("2026-03-02"),
    minuteOfDay: 420,
    weightKg: 78.4,
    impedance50kHzOhm: 558,
    impedance250kHzOhm: 503,
    standard: true,
    ...over,
  }));
}

const OPTIONS: ProtocolOptions = { morningFromMinute: 300, morningToMinute: 600, usualToleranceMinutes: 90 };

const LABELS: ShareLabels = {
  title: "Weigh-in",
  weight: "Weight",
  weekAverage: "7-day average",
  change: "Change",
  impedance50kHz: "Z 50 kHz",
  impedance250kHz: "Z 250 kHz",
  impedanceRatio: "Z250/Z50",
  weightUnit: "kg",
  impedanceUnit: "ohm",
};

function share(over: Partial<ShareInput> = {}): ShareInput {
  return { day: d("2026-03-02"), weightKg: 78.4, labels: LABELS, decimals: 1, decimalSeparator: ".", ...over };
}

describe("createScaleMeasurement", () => {
  it("accepts a complete measurement and keeps the raw numbers", () => {
    const m = make();
    expect(m.weightKg).toBe(78.4);
    expect(m.impedance50kHzOhm).toBe(558);
    expect(m.impedance250kHzOhm).toBe(503);
    expect(m.complete).toBe(true);
  });

  it("a single frequency is valid but not complete; the missing one is undefined, not 0", () => {
    const m = make({ impedance250kHzOhm: undefined });
    expect(m.complete).toBe(false);
    expect("impedance250kHzOhm" in m).toBe(false);
    expect(m.impedance250kHzOhm).toBeUndefined();
    expect(make({ impedance50kHzOhm: undefined, impedance250kHzOhm: undefined }).complete).toBe(false);
  });

  it("rejects impedance 0 and 5000 (sensor plausibility, not physiology) and accepts the bounds", () => {
    for (const bad of [0, 5000, 99.9, 1500.1, Number.NaN, Number.POSITIVE_INFINITY, -300]) {
      expect(createScaleMeasurement({ id: "x", day: d("2026-03-02"), minuteOfDay: 1, weightKg: 70, impedance50kHzOhm: bad, standard: true })).toEqual({ ok: false, error: "invalid-impedance" });
      expect(createScaleMeasurement({ id: "x", day: d("2026-03-02"), minuteOfDay: 1, weightKg: 70, impedance250kHzOhm: bad, standard: true })).toEqual({ ok: false, error: "invalid-impedance" });
    }
    expect(make({ impedance50kHzOhm: 100, impedance250kHzOhm: 1500 }).complete).toBe(true);
  });

  it("rejects hostile input", () => {
    const base = { id: "x", day: d("2026-03-02"), minuteOfDay: 10, weightKg: 70, standard: true };
    expect(createScaleMeasurement({ ...base, minuteOfDay: 1440 })).toEqual({ ok: false, error: "invalid-minute" });
    expect(createScaleMeasurement({ ...base, minuteOfDay: -1 })).toEqual({ ok: false, error: "invalid-minute" });
    expect(createScaleMeasurement({ ...base, minuteOfDay: 10.5 })).toEqual({ ok: false, error: "invalid-minute" });
    expect(createScaleMeasurement({ ...base, minuteOfDay: Number.NaN })).toEqual({ ok: false, error: "invalid-minute" });
    expect(createScaleMeasurement({ ...base, day: d("2026-02-30") })).toEqual({ ok: false, error: "invalid-day" });
    expect(createScaleMeasurement({ ...base, weightKg: Number.NaN })).toEqual({ ok: false, error: "invalid-weight" });
    expect(createScaleMeasurement({ ...base, weightKg: 0 })).toEqual({ ok: false, error: "invalid-weight" });
    expect(createScaleMeasurement({ ...base, weightKg: 500.1 })).toEqual({ ok: false, error: "invalid-weight" });
    expect(createScaleMeasurement({ ...base, id: "  " })).toEqual({ ok: false, error: "invalid-id" });
    expect(createScaleMeasurement({ ...base, nonStandardReason: "socks" })).toEqual({ ok: false, error: "reason-on-standard" });
    expect(createScaleMeasurement({ ...base, standard: false, nonStandardReason: "bogus" as never })).toEqual({ ok: false, error: "invalid-reason" });
    expect(createScaleMeasurement({ ...base, weightKg: 500 }).ok).toBe(true);
  });

  it("keeps the heart rate the scale broadcast (bpm, raw); absent stays absent, garbage is refused", () => {
    expect(make({ heartRateBpm: 58 }).heartRateBpm).toBe(58);
    expect("heartRateBpm" in make()).toBe(false);
    for (const bad of [0, 24.9, 250.1, Number.NaN, -60]) {
      expect(createScaleMeasurement({ id: "x", day: d("2026-03-02"), minuteOfDay: 1, weightKg: 70, heartRateBpm: bad, standard: true })).toEqual({ ok: false, error: "invalid-heart-rate" });
    }
    expect(make({ heartRateBpm: 25 }).heartRateBpm).toBe(25);
    expect(make({ heartRateBpm: 250 }).heartRateBpm).toBe(250);
  });

  it("is frozen and keeps optional metadata", () => {
    const m = make({ standard: false, nonStandardReason: "after-meal", note: "n", deviceModel: "S400", firmwareSmoothed: true });
    expect(Object.isFrozen(m)).toBe(true);
    expect(m).toMatchObject({ nonStandardReason: "after-meal", note: "n", deviceModel: "S400", firmwareSmoothed: true });
  });
});

describe("protocolCheck", () => {
  it("a standard morning measurement gives no warning", () => {
    expect(value(protocolCheck(make(), OPTIONS))).toEqual([]);
  });

  it("warns, never alters: late hour, non standard, one frequency, smoothed", () => {
    const m = make({ minuteOfDay: 1200, standard: false, nonStandardReason: "after-training", impedance250kHzOhm: undefined, firmwareSmoothed: true });
    const w = value(protocolCheck(m, OPTIONS));
    expect(w.map((x) => x.code)).toEqual(["outside-morning-window", "non-standard", "single-frequency", "firmware-smoothed"]);
    expect(w[1]).toEqual({ code: "non-standard", reason: "after-training" });
    expect(w[2]).toEqual({ code: "single-frequency", present: "50kHz" });
    expect(m.weightKg).toBe(78.4);
  });

  it("window bounds are inclusive", () => {
    expect(value(protocolCheck(make({ minuteOfDay: 300 }), OPTIONS))).toEqual([]);
    expect(value(protocolCheck(make({ minuteOfDay: 600 }), OPTIONS))).toEqual([]);
    expect(value(protocolCheck(make({ minuteOfDay: 601 }), OPTIONS)).map((x) => x.code)).toEqual(["outside-morning-window"]);
  });

  it("flags a time far from the median of previous standard ones", () => {
    // median of 420, 430, 440 = 430; 560 - 430 = 130 > 90
    const w = value(protocolCheck(make({ minuteOfDay: 560 }), OPTIONS, [420, 440, 430]));
    expect(w).toEqual([{ code: "differs-from-usual-time", minuteOfDay: 560, usualMinute: 430, differenceMinutes: 130 }]);
    // exactly at tolerance: 520 - 430 = 90, not flagged
    expect(value(protocolCheck(make({ minuteOfDay: 520 }), OPTIONS, [420, 440, 430]))).toEqual([]);
    // even count: median of 400, 440 = 420
    expect(value(protocolCheck(make({ minuteOfDay: 540 }), OPTIONS, [400, 440]))[0]).toMatchObject({ usualMinute: 420 });
  });

  it("rejects bad options and bad history", () => {
    expect(protocolCheck(make(), { ...OPTIONS, morningFromMinute: 700 })).toEqual({ ok: false, error: "invalid-window" });
    expect(protocolCheck(make(), { ...OPTIONS, morningToMinute: 1440 })).toEqual({ ok: false, error: "invalid-window" });
    expect(protocolCheck(make(), { ...OPTIONS, usualToleranceMinutes: Number.NaN })).toEqual({ ok: false, error: "invalid-tolerance" });
    expect(protocolCheck(make(), OPTIONS, [1440])).toEqual({ ok: false, error: "invalid-minute" });
  });
});

describe("toWeighIn", () => {
  it("keeps the raw weight and the provenance scale, with no body fat", () => {
    const w = value(toWeighIn(make({ note: "after waking" }), "w1"));
    expect(w).toEqual({ id: "w1", day: "2026-03-02", weightKg: 78.4, source: "scale", note: "after waking" });
    expect("bodyFatPercent" in w).toBe(false);
  });

  it("propagates the weigh-in validation", () => {
    expect(toWeighIn(make(), " ")).toEqual({ ok: false, error: "invalid-id" });
  });
});

describe("raw data", () => {
  it("impedance ratio 503 / 558 = 0.9014", () => {
    // 558 * 0.9 = 502.2; remainder 0.8 / 558 = 0.00143 => 0.90143
    expect(impedanceRatio(make())).toBeCloseTo(0.9014, 4);
  });

  it("the ratio needs both frequencies and is null otherwise, never 0", () => {
    expect(impedanceRatio(make({ impedance250kHzOhm: undefined }))).toBeNull();
    expect(impedanceRatio(make({ impedance50kHzOhm: undefined }))).toBeNull();
  });

  it("rawMean is the arithmetic mean of the present values with the sample count", () => {
    expect(rawMean([78.4, 78.2, 78.6])).toEqual({ mean: expect.closeTo(78.4, 10), n: 3 });
    expect(rawMean([1, undefined, null, Number.NaN, 3])).toEqual({ mean: 2, n: 2 });
    expect(rawMean([])).toEqual({ mean: null, n: 0 });
  });

  it("rawSeries: mean of 3 standard 78.4/78.2/78.6 = 78.4; non-standard excluded unless asked", () => {
    // (78.4 + 78.2 + 78.6) / 3 = 235.2 / 3 = 78.4
    const ms = [
      make({ id: "a", day: d("2026-03-02"), weightKg: 78.4 }),
      make({ id: "b", day: d("2026-03-02"), weightKg: 78.2 }),
      make({ id: "c", day: d("2026-03-02"), weightKg: 78.6 }),
      make({ id: "x", day: d("2026-03-02"), weightKg: 80, standard: false, nonStandardReason: "after-meal" }),
      make({ id: "y", day: d("2026-03-04"), weightKg: 79, impedance250kHzOhm: undefined }),
    ];
    const s = value(rawSeries(ms, d("2026-03-01"), d("2026-03-04")));
    expect(s.points.map((p) => p.day)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"]);
    expect(s.points[0]).toMatchObject({ n: 0, weightKg: null, impedance50kHzOhm: null, impedanceRatio: null });
    expect(s.points[1]?.n).toBe(3);
    expect(s.points[1]?.weightKg).toBeCloseTo(78.4, 10);
    expect(s.points[1]?.impedanceRatio).toBeCloseTo(503 / 558, 10);
    expect(s.points[2]?.weightKg).toBeNull();
    // 2026-03-04 has only 50 kHz: 250 kHz and the ratio are null, with zero samples
    expect(s.points[3]).toMatchObject({ n: 1, weightKg: 79, n50: 1, n250: 0, impedance250kHzOhm: null, impedanceRatio: null });
    // 2 days with data out of 4
    expect(s.daysWithData).toBe(2);
    expect(s.coverage).toBe(0.5);
    const all = value(rawSeries(ms, d("2026-03-02"), d("2026-03-02"), { includeNonStandard: true }));
    // (78.4 + 78.2 + 78.6 + 80) / 4 = 315.2 / 4 = 78.8
    expect(all.points[0]?.n).toBe(4);
    expect(all.points[0]?.weightKg).toBeCloseTo(78.8, 10);
  });

  it("rawSeries rejects bad ranges", () => {
    expect(rawSeries([], d("2026-03-05"), d("2026-03-01"))).toEqual({ ok: false, error: "invalid-range" });
    expect(rawSeries([], d("2026-02-30"), d("2026-03-01"))).toEqual({ ok: false, error: "invalid-day" });
    expect(rawSeries([], d("2000-01-01"), d("2026-03-01"))).toEqual({ ok: false, error: "range-too-long" });
  });

  it("does not mutate its input", () => {
    const ms = Object.freeze([make()]);
    expect(rawSeries(ms, d("2026-03-02"), d("2026-03-02")).ok).toBe(true);
  });
});

describe("formatDecimal", () => {
  it("rounds half up with the chosen separator", () => {
    expect(value(formatDecimal(78.45, 1, "."))).toBe("78.5");
    expect(value(formatDecimal(78.45, 2, ","))).toBe("78,45");
    expect(value(formatDecimal(78.44, 1, "."))).toBe("78.4");
    expect(value(formatDecimal(78.5, 0, "."))).toBe("79");
    expect(value(formatDecimal(0.05, 1, "."))).toBe("0.1");
    expect(value(formatDecimal(-0.25, 1, "."))).toBe("-0.2");
    expect(value(formatDecimal(-0.26, 1, "."))).toBe("-0.3");
    expect(value(formatDecimal(-0.04, 1, "."))).toBe("0.0");
    expect(value(formatDecimal(0.9014, 3, ","))).toBe("0,901");
  });

  it("rejects hostile arguments", () => {
    expect(formatDecimal(Number.NaN, 1, ".")).toEqual({ ok: false, error: "invalid-value" });
    expect(formatDecimal(1e12, 1, ".")).toEqual({ ok: false, error: "invalid-value" });
    expect(formatDecimal(1, 4, ".")).toEqual({ ok: false, error: "invalid-decimals" });
    expect(formatDecimal(1, 1.5, ".")).toEqual({ ok: false, error: "invalid-decimals" });
    expect(formatDecimal(1, 1, ";" as never)).toEqual({ ok: false, error: "invalid-separator" });
  });

  it("property: the rounded text is within half a unit of the last digit", () => {
    fc.assert(fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), fc.integer({ min: 0, max: 3 }), (x, dec) => {
      const text = value(formatDecimal(x, dec, "."));
      const back = Number(text);
      let p = 1;
      for (let i = 0; i < dec; i += 1) p *= 10;
      const diff = back > x ? back - x : x - back;
      expect(diff).toBeLessThanOrEqual(0.5 / p + 1e-6);
    }));
  });
});

describe("shareText", () => {
  it("weight only: two lines, no average and no change", () => {
    expect(value(shareText(share()))).toBe("Weigh-in · 2026-03-02\nWeight: 78.4 kg");
  });

  it("with week average and change, signs and comma", () => {
    // 78.45 -> 78.5 (half up) at 1 decimal; -0.25 -> -0.2 (half up)
    expect(value(shareText(share({ weekAverageKg: 78.45, changeKg: -0.25 })))).toBe(
      "Weigh-in · 2026-03-02\nWeight: 78.4 kg\n7-day average: 78.5 kg\nChange: -0.2 kg",
    );
    expect(value(shareText(share({ decimals: 2, decimalSeparator: ",", weekAverageKg: 78.45, changeKg: 0.3 })))).toBe(
      "Weigh-in · 2026-03-02\nWeight: 78,40 kg\n7-day average: 78,45 kg\nChange: +0,30 kg",
    );
  });

  it("a change that rounds to zero has no sign, and a missing value is omitted rather than 0", () => {
    expect(value(shareText(share({ changeKg: 0.04 })))).toContain("Change: 0.0 kg");
    expect(value(shareText(share({ changeKg: undefined })))).not.toContain("Change");
    expect(value(shareText(share({ decimals: 0 })))).toContain("Weight: 78 kg");
  });

  it("uses only the labels supplied", () => {
    const it = { ...LABELS, title: "Pesata", weight: "Peso", weekAverage: "Media 7 gg" };
    expect(value(shareText(share({ labels: it, weekAverageKg: 78.2, decimalSeparator: "," })))).toBe(
      "Pesata · 2026-03-02\nPeso: 78,4 kg\nMedia 7 gg: 78,2 kg",
    );
  });

  it("rejects hostile input", () => {
    expect(shareText(share({ weightKg: Number.NaN }))).toEqual({ ok: false, error: "invalid-weight" });
    expect(shareText(share({ day: d("2026-02-30") }))).toEqual({ ok: false, error: "invalid-day" });
    expect(shareText(share({ weekAverageKg: Number.NaN }))).toEqual({ ok: false, error: "invalid-value" });
    expect(shareText(share({ decimals: 9 }))).toEqual({ ok: false, error: "invalid-decimals" });
  });
});

describe("shareCardModel", () => {
  const full = share({ weekAverageKg: 78.2, changeKg: -0.3, impedance50kHzOhm: 558, impedance250kHzOhm: 503 });

  it("fixed order whatever the selection order, same numbers as the text", () => {
    const card = value(shareCardModel(full, ["change", "impedanceRatio", "weekAverage"]));
    expect(card.width).toBe(1080);
    expect(card.height).toBe(1920);
    expect(card.main).toEqual({ label: "Weight", value: "78.4", unit: "kg" });
    expect(card.metrics.map((m) => m.key)).toEqual(["weekAverage", "change", "impedanceRatio"]);
    expect(card.metrics.map((m) => m.value)).toEqual(["78.2", "-0.3", "0.901"]);
    const text = value(shareText(full));
    expect(text).toContain(`${card.main.value} kg`);
    expect(text).toContain(`${card.metrics[0]?.value} kg`);
    expect(text).toContain(`${card.metrics[1]?.value} kg`);
  });

  it("shows raw impedances as whole ohm and drops metrics with no value", () => {
    const card = value(shareCardModel(full, ["impedance50kHz", "impedance250kHz"]));
    expect(card.metrics).toEqual([
      { key: "impedance50kHz", label: "Z 50 kHz", value: "558", unit: "ohm" },
      { key: "impedance250kHz", label: "Z 250 kHz", value: "503", unit: "ohm" },
    ]);
    const sparse = value(shareCardModel(share({ weekAverageKg: 78.2 }), ["weekAverage", "change"]));
    expect(sparse.metrics.map((m) => m.key)).toEqual(["weekAverage"]);
  });

  it("needs 2 to 4 distinct valid metrics", () => {
    expect(shareCardModel(full, ["change"])).toEqual({ ok: false, error: "invalid-selection" });
    expect(shareCardModel(full, ["change", "change"])).toEqual({ ok: false, error: "invalid-selection" });
    expect(shareCardModel(full, ["weekAverage", "change", "impedance50kHz", "impedance250kHz", "impedanceRatio"])).toEqual({ ok: false, error: "invalid-selection" });
    expect(shareCardModel(full, ["weekAverage", "bogus" as never])).toEqual({ ok: false, error: "invalid-selection" });
    expect(shareCardModel(share({ weightKg: 0 }), ["weekAverage", "change"])).toEqual({ ok: false, error: "invalid-weight" });
  });

  it("the model is frozen and the input is untouched", () => {
    const input = Object.freeze({ ...full });
    const card = value(shareCardModel(input, ["weekAverage", "change"]));
    expect(Object.isFrozen(card)).toBe(true);
    expect(Object.isFrozen(card.metrics)).toBe(true);
    expect(input.weightKg).toBe(78.4);
  });
});
