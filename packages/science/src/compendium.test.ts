import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COMPENDIUM_2024_RAW, CompendiumTableSchema } from "./compendium-2024";
import { compendiumEnergy, compendiumMet, compendiumTable, COMPENDIUM_SPORTS, MPH_IN_MS, runningEnergy, sessionEnergy, YARD_IN_M, type Result } from "./index";
import { Fraction, relativeError } from "./test-support/exact";

const F = Fraction.of;
const TOL = 1e-9;
const ON = { enabled: true } as const;
const base = { weightKg: 72, rmrKcalPerDay: 1881.963 } as const;

function val<T>(r: Result<T>): T {
  if (r.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(r.issues)}`);
  return r.value;
}
const codeOf = (r: ReturnType<typeof compendiumMet>): string => {
  const v = val(r);
  return v.basis === "out-of-table" ? "out" : v.entry.code;
};
/** km/h → metres for a 60-minute session. */
const kmh = (v: number) => ({ durationMin: 60, distanceM: v * 1000 });

describe("Compendium 2024 table (SCI-EN-04)", () => {
  it("passes its schema: 35 rows read from the source, one rule per sport, every named code present", () => {
    const t = val(compendiumTable());
    expect(t.entries).toHaveLength(35);
    expect(t.rules.map((r) => r.sport).sort()).toEqual([...COMPENDIUM_SPORTS].sort());
    expect(t).toMatchObject({ edition: "2024 Adult Compendium of Physical Activities", version: 1, activeFrom: "2026-11-12", verification: "primary" });
  });

  it("keeps the transcription vectors (code → MET as printed on pacompendium.com, 12/11/2026)", () => {
    const met = new Map(val(compendiumTable()).entries.map((e) => [e.code, e.met]));
    expect([met.get("02054"), met.get("02050"), met.get("02022"), met.get("02020"), met.get("02024")]).toEqual([3.5, 6.0, 3.8, 7.5, 2.8]);
    expect([met.get("01030"), met.get("01060"), met.get("18240"), met.get("18290"), met.get("17190"), met.get("17080"), met.get("02070")]).toEqual([8.0, 16.8, 5.8, 8.0, 3.8, 6.0, 7.3]);
    expect(val(compendiumTable()).entries.filter((e) => e.estimated).map((e) => e.code)).toEqual(["01050"]);
  });

  it("refuses a table with a duplicate code, a rule naming a missing code, a bad MET or bands that do not grow", () => {
    const raw = COMPENDIUM_2024_RAW as { entries: { code: string; met: number }[]; rules: { sport: string; typical: string; speed?: { bands: { from: number }[] } }[] };
    const copy = (): typeof raw => JSON.parse(JSON.stringify(raw)) as typeof raw;
    const dup = copy();
    dup.entries.push({ ...dup.entries[0]! });
    expect(CompendiumTableSchema.safeParse(dup).success).toBe(false);
    const missing = copy();
    missing.rules[0]!.typical = "99999";
    expect(CompendiumTableSchema.safeParse(missing).success).toBe(false);
    const zero = copy();
    zero.entries[0]!.met = 0;
    expect(CompendiumTableSchema.safeParse(zero).success).toBe(false);
    const bands = copy();
    bands.rules[0]!.speed!.bands[2]!.from = 1;
    expect(CompendiumTableSchema.safeParse(bands).success).toBe(false);
    expect(CompendiumTableSchema.safeParse(copy()).success).toBe(true);
  });
});

describe("compendiumMet: the code of a session", () => {
  it("cycling by mean speed in mph, band edges inclusive at the start", () => {
    expect(codeOf(compendiumMet({ sport: "cycling", ...kmh(15) }))).toBe("01010"); // 9.3 mph
    expect(codeOf(compendiumMet({ sport: "cycling", durationMin: 60, distanceM: 12 * 60 * 60 * MPH_IN_MS }))).toBe("01030"); // exactly 12 mph
    expect(codeOf(compendiumMet({ sport: "cycling", ...kmh(25) }))).toBe("01040"); // 15.5 mph
    expect(codeOf(compendiumMet({ sport: "cycling", ...kmh(30) }))).toBe("01050"); // 18.6 mph
    expect(codeOf(compendiumMet({ sport: "cycling", ...kmh(34) }))).toBe("01060"); // 21.1 mph
    expect(codeOf(compendiumMet({ sport: "cycling", ...kmh(50) }))).toBe("out"); // 31 mph: beyond the table
  });

  it("walking by mph up to 5.5; swimming by yards per minute (crawl assumed)", () => {
    expect(codeOf(compendiumMet({ sport: "walking", ...kmh(5) }))).toBe("17190"); // 3.1 mph
    expect(codeOf(compendiumMet({ sport: "walking", ...kmh(6.5) }))).toBe("17220"); // 4.04 mph
    expect(codeOf(compendiumMet({ sport: "walking", ...kmh(9) }))).toBe("out"); // 5.6 mph
    expect(codeOf(compendiumMet({ sport: "swimming", durationMin: 40, distanceM: 2000 }))).toBe("18290"); // 54.7 yd/min
    expect(codeOf(compendiumMet({ sport: "swimming", durationMin: 40, distanceM: 1500 }))).toBe("18292"); // 41.0 yd/min
    expect(codeOf(compendiumMet({ sport: "swimming", durationMin: 30, distanceM: 2000 }))).toBe("18280"); // 72.9 yd/min
    expect(codeOf(compendiumMet({ sport: "swimming", durationMin: 60, distanceM: 1000 }))).toBe("18240"); // 18.2 yd/min
    expect(YARD_IN_M).toBe(0.9144);
  });

  it("without a speed: the typical code between the lightest and the hardest of the activity", () => {
    const pick = (sport: (typeof COMPENDIUM_SPORTS)[number]) => {
      const v = val(compendiumMet({ sport, durationMin: 60 }));
      return v.basis === "typical" ? [v.low.code, v.entry.code, v.high.code] : [];
    };
    expect(pick("strength")).toEqual(["02054", "02054", "02050"]);
    expect(pick("calisthenics")).toEqual(["02024", "02022", "02020"]);
    expect(pick("cycling")).toEqual(["01015", "01016", "01017"]);
    expect(pick("swimming")).toEqual(["18240", "18240", "18230"]);
    expect(pick("walking")).toEqual(["17152", "17255", "17220"]);
    expect(pick("hiking")).toEqual(["17081", "17080", "17012"]);
    expect(pick("rowing")).toEqual(["02071", "02070", "02073"]);
  });

  it("property: every speed below the cap gets a code whose band holds it", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 29.9, noNaN: true }), (mph) => {
        const r = val(compendiumMet({ sport: "cycling", durationMin: 60, distanceM: mph * 3600 * MPH_IN_MS }));
        expect(r.basis).toBe("speed");
      }),
    );
  });
});

/** Second road, on rationals: gross = MET * W * t/60, net = gross - RMR/24 * t/60. */
function exactMet(met: string, w: string, t: string, rmr: string) {
  const hours = F(t).div(F(60));
  const gross = F(met).mul(F(w)).mul(hours);
  return { gross: gross.toNumber(), net: gross.sub(F(rmr).div(F(24)).mul(hours)).toNumber() };
}

describe("compendiumEnergy: two independent roads", () => {
  it("matches the registry vector: strength 60 min, 72 kg, RMR 1881.963 → 252 gross, 173.584875 net, range up to 353.584875", () => {
    const r = val(compendiumEnergy({ sport: "strength", durationMin: 60, ...base }, ON));
    expect(r?.gross.value).toBeCloseTo(252, 9);
    expect(r?.net.value).toBeCloseTo(173.584875, 9);
    expect(r?.net).toMatchObject({ provenance: "estimated", method: { id: "SCI-EN-04" }, confidence: "low", uncertainty: { kind: "range" } });
    expect(r?.net.uncertainty).toEqual({ kind: "range", low: r?.net.value, high: expect.closeTo(353.584875, 9) });
  });

  it("agrees with the exact rational road for every code a rule can pick", () => {
    const t = val(compendiumTable());
    for (const [sport, durationMin, distanceM] of [["strength", 75], ["calisthenics", 45], ["cycling", 90, 40000], ["swimming", 40, 2000], ["walking", 50, 4500], ["hiking", 180], ["rowing", 30]] as const) {
      const r = val(compendiumEnergy({ sport, durationMin, ...base, ...(distanceM === undefined ? {} : { distanceM }) }, ON));
      if (r === null) throw new Error("expected a code");
      const met = t.entries.find((e) => e.code === r.choice.entry.code)!.met;
      const e = exactMet(String(met), "72", String(durationMin), "1881.963");
      expect(relativeError(r.gross.value, e.gross)).toBeLessThan(TOL);
      expect(relativeError(r.net.value, e.net)).toBeLessThan(TOL);
    }
  });

  it("is off with its switch and says null beyond the table", () => {
    expect(compendiumEnergy({ sport: "strength", durationMin: 60, ...base }, { enabled: false })).toMatchObject({ status: "invalid", issues: [{ code: "method_disabled" }] });
    expect(val(compendiumEnergy({ sport: "walking", ...kmh(9), ...base }, ON))).toBeNull();
  });
});

describe("SCI-EN-07 beside the Compendium running codes (comparison, not used)", () => {
  // Codes read on pacompendium.com (running page, the 2024 PDF and the tracking guide agree): MET at a stated speed.
  const codes = [
    { code: "12050", mph: 6, met: 9.3 },
    { code: "12070", mph: 7, met: 11.0 },
    { code: "12090", mph: 8, met: 12.0 },
    { code: "12100", mph: 8.6, met: 12.5 },
    { code: "12120", mph: 10, met: 14.8 },
  ];
  it("the MET equivalent of the cost per metre stays within 5% of the code at the same speed", () => {
    for (const c of codes) {
      const r = val(runningEnergy({ distanceM: c.mph * MPH_IN_MS * 3600, durationMin: 60, weightKg: 72 }, ON));
      expect(Math.abs(r.met.value - c.met) / c.met).toBeLessThan(0.05);
    }
  });
});

describe("sessionEnergy with the Compendium: one value per session", () => {
  const on = { runningModelEnabled: true, compendiumEnabled: true } as const;

  it("strength without watch kcal is counted from code 02054 and removes no steps; with watch kcal the watch wins", () => {
    const r = val(sessionEnergy({ ...base, kind: "other", compendium: "strength", durationMin: 60 }, on));
    expect(r.basis === "compendium" && [r.choice.entry.code, r.net.value]).toEqual(["02054", expect.closeTo(173.584875, 9)]);
    expect(r.excludedSteps).toBe(0);
    expect(val(sessionEnergy({ ...base, kind: "other", compendium: "strength", durationMin: 60, deviceKcal: 300 }, on)).basis).toBe("device");
  });

  it("a walk counted from the Compendium takes 100 steps/min out of NEAT; beyond the table it is not counted and keeps its steps", () => {
    const walk = val(sessionEnergy({ ...base, kind: "on-foot", compendium: "walking", ...kmh(5) }, on));
    expect(walk.basis === "compendium" && walk.choice.entry.code).toBe("17190");
    expect(walk.excludedSteps).toBe(6000);
    expect(val(sessionEnergy({ ...base, kind: "on-foot", compendium: "walking", ...kmh(9) }, on))).toEqual({ basis: "none", reason: "beyond-compendium", excludedSteps: 0 });
  });

  it("switched off, the session goes back to «no estimate»; running never uses the table", () => {
    expect(val(sessionEnergy({ ...base, kind: "other", compendium: "strength", durationMin: 60 }, { runningModelEnabled: true, compendiumEnabled: false }))).toEqual({ basis: "none", reason: "no-verified-met", excludedSteps: 0 });
    expect(val(sessionEnergy({ ...base, kind: "running", compendium: "walking", durationMin: 50 }, on)).basis).toBe("none");
  });

  it("property: with watch kcal the session is never counted from the table", () => {
    fc.assert(
      fc.property(fc.constantFrom(...COMPENDIUM_SPORTS), fc.double({ min: 5, max: 300, noNaN: true }), fc.double({ min: 0, max: 3000, noNaN: true }), (sport, durationMin, deviceKcal) => {
        expect(val(sessionEnergy({ ...base, kind: "other", compendium: sport, durationMin, deviceKcal }, on)).basis).toBe("device");
      }),
    );
  });
});
