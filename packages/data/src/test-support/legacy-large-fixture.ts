/**
 * A LARGE SYNTHETIC backup of the old Engine (two years, format v3), built from a seeded generator: every name, number
 * and id is made up. Nothing comes from a real backup. It is meant to look like a used file, not a tidy one:
 * special characters, mixed units, unknown (`null`) against typed zero, duplicates, broken references, out-of-range
 * values, odd date keys, a file exported in a far-east timezone, numbers typed as text.
 *
 * `truth` says what was injected on purpose, so a test can check that every defect ends in the quarantine (or is
 * dropped for a stated reason) and that every clean row ends in a record.
 */
import { FAKE_KEY } from "./legacy-fixture";

export interface LargeFixtureOptions {
  readonly seed?: number;
  /** Days of history ending the day before the export (default 730). */
  readonly days?: number;
}

export interface LargeFixtureTruth {
  readonly days: number;
  readonly cleanFoods: number;
  /** Foods that must not become records (impossible macros, negative kcal, no name). */
  readonly brokenFoods: readonly string[];
  readonly brokenRecipes: readonly string[];
  /** Day keys that are not real calendar days. */
  readonly invalidDayKeys: readonly string[];
  /** Plan items that point at a food that does not exist. */
  readonly danglingItems: number;
  readonly weighInDays: number;
  readonly stepsDays: number;
  readonly stepsTotal: number;
}

export interface LargeFixture {
  readonly backup: Record<string, unknown>;
  readonly truth: LargeFixtureTruth;
}

/** Small deterministic generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Riso basmati", "Petto di pollo", "Olio d'oliva «extra»", "Yogurt greco 0%", "Uova \"bio\"", "Pane integrale", "Crème brûlée", "Açaí 🍇", "Müsli", "Tofu 豆腐", "Jalapeño", "Latte (parz. scremato)", "Pasta & fagioli", "Mela/pera", "Caffè ☕", "<b>script</b>", "Ünïcödé — test", "Tonno, in scatola"];
const UNITS = ["g", "ml"] as const;
const SOURCES = ["custom", "off", "label", "ocr", "ai", "builtin-edit", "custom"] as const;

const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function legacyLargeBackup(options: LargeFixtureOptions = {}): LargeFixture {
  const rand = rng(options.seed ?? 20261224);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const int = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
  const days = options.days ?? 730;
  const exportDay = Date.UTC(2026, 10, 1);

  // ---- foods
  const foods: Record<string, unknown> = {};
  const goodFoods: string[] = [];
  const brokenFoods: string[] = [];
  for (let i = 0; i < 220; i += 1) {
    const id = `f-${i}`;
    const unit = pick(UNITS);
    const kcal = int(20, 700);
    const p = Math.min(40, int(0, 40));
    const c = Math.min(60, int(0, 60));
    const f = Math.min(30, int(0, 30));
    const per: Record<string, unknown> = { kcal, p, c, f, fib: rand() < 0.5 ? null : int(0, 12), sug: rand() < 0.5 ? null : int(0, 30) };
    if (rand() < 0.1) per["salt"] = 0; // typed zero, not unknown
    foods[id] = {
      id,
      name: `${pick(NAMES)} ${i}`,
      brand: rand() < 0.3 ? pick(["Bio", "Marca «X»", ""]) : "",
      unit,
      per,
      servings: rand() < 0.3 ? [{ l: "1 porzione", g: int(20, 200) }] : [],
      pack: rand() < 0.5 ? int(100, 1000) : 0,
      cat: pick(["pantry", "meat", "dairy", "veg", "other"]),
      role: pick(["C", "P", "F", "V"]),
      meals: ["m"],
      source: pick(SOURCES),
      ...(rand() < 0.05 ? { hidden: true } : {}),
    };
    goodFoods.push(id);
  }
  // Defects: impossible macros, negative kcal, no name, builtin without a table, a barcode of the wrong length.
  foods["f-bad1"] = { id: "f-bad1", name: "Macro impossibili", unit: "g", per: { kcal: 300, p: 90, c: 90, f: 40 }, source: "custom" };
  foods["f-bad2"] = { id: "f-bad2", name: "Kcal negative", unit: "g", per: { kcal: -50, p: 1, c: 1, f: 1 }, source: "custom" };
  foods["f-bad3"] = { id: "f-bad3", name: "", unit: "g", per: { kcal: 100, p: 1, c: 1, f: 1 }, source: "custom" };
  foods["f-bad4"] = { id: "f-bad4", name: "Fuori scala", unit: "g", per: { kcal: 1e9, p: 1, c: 1, f: 1 }, source: "custom" };
  foods["f-bad5"] = "not an object";
  brokenFoods.push("f-bad1", "f-bad2", "f-bad3", "f-bad4", "f-bad5");
  // Same name twice (kept as two foods: they are two rows), and a food with kcal as text.
  foods["f-dup"] = { ...(foods["f-1"] as object), id: "f-dup" };
  foods["f-text"] = { id: "f-text", name: "Kcal come testo", unit: "g", per: { kcal: "250", p: "10", c: "30", f: "5" }, source: "custom" };

  // ---- recipes
  const recipes: Record<string, unknown> = {};
  const brokenRecipes: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    const ingredients = Array.from({ length: int(2, 5) }, () => ({ food: pick(goodFoods), g: int(10, 300) }));
    recipes[`r-${i}`] = { id: `r-${i}`, name: `Ricetta ${i} — ${pick(NAMES)}`, servings: int(1, 4), ingredients, note: rand() < 0.3 ? "Mescolare.\nServire caldo." : "", time: int(5, 90), source: "custom", meals: ["m"] };
  }
  recipes["r-bad1"] = { id: "r-bad1", name: "Ingrediente fantasma", servings: 2, ingredients: [{ food: "does-not-exist", g: 100 }] };
  recipes["r-bad2"] = { id: "r-bad2", name: "Porzioni 0", servings: 0, ingredients: [{ food: "f-1", g: 100 }] };
  recipes["r-bad3"] = { id: "r-bad3", name: "Mezza porzione", servings: 1.5, ingredients: [{ food: "f-1", g: 100 }] };
  brokenRecipes.push("r-bad1", "r-bad2", "r-bad3");

  // ---- plan, log, body
  const plan: Record<string, unknown> = {};
  const logm: Record<string, { month: string; days: Record<string, unknown> }> = {};
  const bodyW: Record<string, unknown> = {};
  let danglingItems = 0;
  let weighInDays = 0;
  let stepsDays = 0;
  let stepsTotal = 0;
  let itemSeq = 0;
  for (let d = days; d >= 1; d -= 1) {
    const day = iso(exportDay - d * 86_400_000);
    const meals: Record<string, unknown[]> = {};
    for (const slot of ["breakfast", "lunch", "dinner", "snack"]) {
      if (rand() < 0.15) continue;
      const list: unknown[] = [];
      for (let k = int(1, 3); k > 0; k -= 1) {
        itemSeq += 1;
        const roll = rand();
        if (roll < 0.55) list.push({ id: `i-${itemSeq}`, kind: "food", ref: pick(goodFoods), qty: int(20, 250), eaten: rand() < 0.8 });
        else if (roll < 0.85) list.push({ id: `i-${itemSeq}`, kind: "recipe", ref: `r-${int(0, 59)}`, qty: int(1, 2), eaten: rand() < 0.8 });
        else if (roll < 0.92) list.push({ id: `i-${itemSeq}`, kind: "quick", name: "Cena fuori", m: { kcal: int(300, 1200), p: int(10, 50), c: int(20, 120), f: int(5, 60) }, eaten: true });
        else if (roll < 0.96) {
          danglingItems += 1;
          list.push({ id: `i-${itemSeq}`, kind: "food", ref: `gone-${itemSeq}`, qty: 100 });
        } else if (roll < 0.98) list.push({ id: `i-${itemSeq}`, kind: "food", ref: pick(goodFoods), qty: -5 });
        else list.push({ id: `i-${itemSeq}`, kind: "food", ref: pick(goodFoods), qty: "centocinquanta" });
      }
      meals[slot] = list;
    }
    plan[day] = { date: day, meals };

    const month = day.slice(0, 7);
    const doc = (logm[month] ??= { month, days: {} });
    const entry: Record<string, unknown> = {};
    if (rand() < 0.85) {
      entry["weight"] = Math.round((78 + 4 * Math.sin(d / 40) + (rand() - 0.5)) * 10) / 10;
      entry["weightSrc"] = pick(["man", "icu", "man", undefined]);
      if (rand() < 0.04) entry["estW"] = true;
      weighInDays += 1;
    }
    if (rand() < 0.3) entry["bf"] = rand() < 0.1 ? 0 : Math.round((14 + rand() * 4) * 10) / 10;
    if (rand() < 0.7) {
      const steps = int(2000, 18_000);
      entry["steps"] = steps;
      stepsDays += 1;
      stepsTotal += steps;
    }
    if (rand() < 0.5) entry["sleep"] = rand() < 0.1 ? 0 : Math.round((5 + rand() * 4) * 10) / 10;
    if (rand() < 0.4) entry["water"] = rand() < 0.1 ? 0 : int(500, 3500);
    if (rand() < 0.3) entry["rhr"] = int(44, 70);
    if (rand() < 0.3) entry["hrv"] = int(30, 110);
    if (rand() < 0.4) entry["workouts"] = [{ wid: `w-${day}`, sport: pick(["Run", "Calisthenics", "Run", "Swim", "Yoga"]), min: int(20, 90), km: rand() < 0.6 ? Math.round(rand() * 15 * 10) / 10 : undefined, hr: rand() < 0.5 ? int(110, 175) : undefined }];
    if (rand() < 0.03) entry["workouts"] = [{ wid: `wx-${day}`, sport: "Run", min: 45, km: "7,5" }];
    doc.days[day] = entry;
    if (rand() < 0.2) bodyW[day] = Math.round((78 + rand() * 4) * 10) / 10;
  }
  // Odd day keys: not real days, a missing zero, a time attached.
  const invalidDayKeys = ["2025-02-30", "2025-13-01", "garbage", "2025-1-5"];
  for (const k of invalidDayKeys) plan[k] = { date: k, meals: { lunch: [{ id: `i-k-${k}`, kind: "food", ref: "f-1", qty: 100 }] } };

  const bodyM: Record<string, unknown> = {};
  for (let w = 0; w < 100; w += 1) bodyM[iso(exportDay - (w * 7 + 3) * 86_400_000)] = { waist: 80 + rand() * 4, hips: 95, armR: 33.5, calf: rand() < 0.2 ? 0 : 38, neck: rand() < 0.1 ? "37,5" : 37 };

  const pantry: Record<string, unknown> = {};
  for (let i = 0; i < 40; i += 1) pantry[`f-${i}`] = { g: int(0, 2000), ...(rand() < 0.3 ? { exp: "2027-01-15" } : {}) };
  pantry["ghost"] = { g: 100 };

  const backup: Record<string, unknown> = {
    app: "Engine",
    version: 3,
    // The export day in a timezone far east of Greenwich: the local day is already the 1st, the UTC day is not.
    exported: "2026-11-01T01:30:00.000+14:00",
    settings: { onboarded: true, fit: { profile: { sex: "Male", height: 181 } }, intervals: { athlete: "i0", key: FAKE_KEY }, ai: { services: [{ id: "s1", provider: "gemini", key: FAKE_KEY, on: true }] } },
    foods,
    recipes,
    days: plan,
    logm,
    body: { w: bodyW, m: bodyM, photos: [] },
    train: {
      goals: [{ id: "gl-1", kind: "weight", target: 76, startVal: 81, start: "2025-01-01", due: "2026-12-31", name: "Definizione" }],
      pbs: Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, date: iso(exportDay - (i + 1) * 30 * 86_400_000), dist: pick(["5k", "10k"]), sec: int(1300, 3200) })),
      calis: Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, date: iso(exportDay - (i + 1) * 20 * 86_400_000), ex: "Pull-up", test: "Max reps (BW)", val: int(5, 18) })),
    },
    shop: { pantry, buys: [{ d: "2026-10-01", id: "f-1", g: 1000, eur: 2.1, bid: "b1" }], prices: { "f-1": { eur: 2.1, g: 1000, at: "2026-10-01" } }, extras: [{ id: "x1", text: "Sacchi", done: false, eur: 3.99 }] },
  };

  return { backup, truth: { days, cleanFoods: goodFoods.length, brokenFoods, brokenRecipes, invalidDayKeys, danglingItems, weighInDays, stepsDays, stepsTotal } };
}

/** The same file as an old format: version 1, app "Fuel", without the parts added later. */
export function legacyOldFormat(version: 1 | 2): Record<string, unknown> {
  const { backup } = legacyLargeBackup({ days: 60 });
  const rest: Record<string, unknown> = { ...backup };
  delete rest["train"];
  delete rest["shop"];
  return { ...rest, app: "Fuel", version };
}
