/**
 * A SYNTHETIC backup of the old Engine (format v3): every name, number and id is made up for the tests.
 * Nothing comes from a real backup. The "key" in the settings is a placeholder that must never come out.
 */
export const FAKE_KEY = "synthetic-placeholder-not-a-key";

const food = (id: string, name: string, kcal: number | null, p: number, c: number, f: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  name,
  brand: "",
  unit: "g",
  per: { kcal, p, c, f, fib: null },
  servings: [],
  pack: 0,
  cat: "pantry",
  role: "C",
  meals: ["m"],
  source: "custom",
  ...extra,
});

export function legacyBackup(): Record<string, unknown> {
  return {
    app: "Engine",
    version: 3,
    exported: "2026-10-05T08:00:00.000Z",
    settings: {
      onboarded: true,
      fit: { profile: { sex: "Male", height: 180 } },
      sleep: { target: 7.5, wake: "07:00" },
      feat: { battery: true, journal: true },
      player: { pushCount: "auto", voice: 0.8 },
      intervals: { athlete: "i0", key: FAKE_KEY },
      ai: { services: [{ id: "s1", provider: "gemini", key: FAKE_KEY, on: true }] },
    },
    foods: {
      "t-rice": food("t-rice", "Test rice", 350, 7, 78, 1, { pack: 1000, per: { kcal: 350, p: 7, c: 78, f: 1, fib: 1.4, sug: null, sat: 0.2, salt: 0, mg: 25 } }),
      "t-chicken": food("t-chicken", "Test chicken", 110, 23, 0, 2, { cat: "meat", catUser: true, stores: ["st1"] }),
      "t-oil": food("t-oil", "Test oil", 884, 0, 0, 100, { unit: "ml", pack: 500, cat: "pantry" }),
      "t-yogurt": food("t-yogurt", "Test yogurt", 60, 10, 4, 0, { source: "ai", est: true }),
      "t-eggs": food("t-eggs", "Test eggs", 140, 12.5, 0.5, 9.7, { source: "builtin-edit", countable: true, servings: [{ l: "1 egg", g: 60 }] }),
      "t-bar": food("t-bar", "Test bar", 380, 20, 40, 12, { source: "off", barcode: "8000000000017" }),
      "t-crackers": food("t-crackers", "Test crackers", 420, 10, 70, 10, { source: "label", barcode: "123" }),
      "t-old": food("t-old", "Old snack", 500, 5, 60, 25, { hidden: true }),
      "t-bin": food("t-bin", "Binned food", 100, 1, 1, 1, { hidden: true }),
      "t-bad": food("t-bad", "Impossible food", 300, 60, 60, 10),
    },
    recipes: {
      "t-bowl": { id: "t-bowl", name: "Test bowl", servings: 2, meals: ["m"], source: "custom", note: "Mix.", time: 20, ingredients: [{ food: "t-rice", g: 200 }, { food: "t-chicken", g: 300 }, { food: "t-oil", g: 10 }] },
      "t-half": { id: "t-half", name: "Half recipe", servings: 1.5, ingredients: [{ food: "t-rice", g: 100 }] },
      "t-tonno": { id: "t-tonno", name: "Pasta test", servings: 1, ingredients: [{ food: "pasta", g: 90 }, { food: "t-oil", g: 8 }] },
      "t-dup": { id: "t-dup", name: "Twice rice", servings: 1, ingredients: [{ food: "t-rice", g: 50 }, { food: "t-rice", g: 30 }, { food: "t-oil", g: 0 }] },
    },
    days: {
      "2026-10-01": {
        date: "2026-10-01",
        lock: { lunch: true },
        meals: {
          lunch: [{ id: "it-1", kind: "recipe", ref: "t-bowl", qty: 1, eaten: true }],
          dinner: [
            { id: "it-2", kind: "food", ref: "t-rice", qty: 100, eaten: false },
            { id: "it-3", kind: "quick", name: "Pizza", m: { kcal: 800, p: 30, c: 90, f: 30 }, eaten: true },
          ],
        },
      },
      "2026-10-02": {
        date: "2026-10-02",
        override: { kcal: 2500 },
        meals: {
          dinner: [{ id: "it-4", kind: "food", ref: "t-old", qty: 50, eaten: true }],
          snack: [{ id: "it-5", kind: "recipe", ref: "t-tonno", qty: 1 }],
        },
      },
      "2026-10-03": {
        date: "2026-10-03",
        meals: {
          lunch: [{ id: "it-6", kind: "recipe", ref: "t-bowl", qty: 2, eaten: true, snap: { name: "Test bowl", sv: 2, ing: [{ food: "t-rice", g: 150 }, { food: "t-chicken", g: 300 }] } }],
          dinner: [{ id: "it-7", kind: "food", ref: "t-eggs", qty: 120, took: { "t-eggs": 120 } }],
        },
      },
    },
    logm: {
      "2026-10": {
        month: "2026-10",
        days: {
          "2026-10-01": { weight: 80.4, weightSrc: "man", bf: 18, bfSrc: "man" },
          "2026-10-02": { weight: 80.1, rhr: 0, water: 0, jr: { m: null } },
          "2026-10-03": { weight: 79.9, estW: true },
          "2026-10-04": {
            weight: 80,
            weightSrc: "icu",
            naps: [{ at: "14:00", min: 20 }],
            sleep: 7.2,
            rhr: 50,
            hrv: 61,
            water: 1500,
            jr: { m: 4, e: 3, s: 2, p: 9, f: 4, n: "slow start", d: [["quads", 2]], t: { m: 1 } },
            planned: [
              { ext: "icu-123", sport: "Run", note: "Easy run", min: 45, km: 8, script: "- 45m Z2" },
              { sport: "Rest" },
              { sport: "Calisthenics", note: "Pull day", min: 30 },
            ],
            workouts: [{ wid: "w1", sport: "Run", min: 40, km: 7, hr: 150, kcal: 480, int: "Moderate", note: "Easy" }],
          },
          "2026-10-05": {
            workouts: [
              { wid: "w2", sport: "Calisthenics", min: 45, sid: "ws1", rpe: 7, note: "Pull day" },
              { wid: "w3", sport: "Run", min: 50, km: 10.2, hr: 155, kcal: 640, elev: 80, ext: "icu-a-i9001", src: "intervals", pw: 210 },
              { wid: "w4", sport: "Calisthenics", min: 30, sid: "ws2", exts: ["icu-a-i9002", "icu-a-i9003"] },
              { wid: "w5", sport: "Rest" },
              { wid: "w6", sport: "Run", km: 5 },
              { wid: "w7", sport: "Swim", min: 30, hr: 20 },
              { wid: "w8", sport: "Run", min: 20, src: "intervals" },
              { wid: "w9", sport: "Run", min: 50, ext: "icu-a-i9001" },
              { wid: "w10", sport: "Yoga", min: 25 },
            ],
            wsess: [
              { id: "ws1", name: "Pull day", min: 45, sets: [{ ex: "Pull-up", reps: [8, 7] }], rec: [{ k: "reps", ex: "Pull-up", val: 13, pb: true, no: true }, { k: "hold", ex: "L-sit", val: 20, done: true }, { k: "hold", ex: "L-sit", val: 25 }] },
              { id: "ws2", name: "Push day", min: 30, sets: [] },
            ],
          },
        },
      },
    },
    body: { w: { "2026-09-30": 81, "2026-10-01": 80.5 }, m: { "2026-10-01": { waist: 80, hips: 95, armR: 33.5, calf: 0 }, "2026-10-08": { waist: 79.5, neck: "37,5" } }, photos: [] },
    train: {
      goals: [
        { id: "gl-1", kind: "weight", target: 76, startVal: 81, start: "2026-09-30", due: "2026-12-31", name: "Cut" },
        { id: "gl-2", kind: "run", km: 10, target: 2399, startVal: 45, start: "2026-09-30" },
      ],
      calis: [
        { id: "c1", date: "2026-09-01", ex: "Pull-up", test: "Max reps (BW)", val: 10, bw: 80 },
        { id: "c2", date: "2026-09-20", ex: "Pull-up", test: "Max reps (BW)", val: 12 },
        { id: "c3", date: "2026-09-25", ex: "Pull-up", test: "Max reps (BW)", val: 11 },
        { id: "c4", date: "2026-09-20", ex: "Pull-up", test: "3RM (+kg)", val: 20 },
        { id: "c5", date: "2026-09-20", ex: "Dip", test: "1RM (+kg)", val: 40 },
        { id: "c6", date: "2026-09-21", ex: "L-sit", test: "Hold (s)", val: 30 },
        { id: "c7", date: "2026-09-21", ex: "Dip", test: "Handstand test", val: 1 },
        { id: "c8", date: "2026-09-22", ex: "Dip", test: "Max reps (BW)", val: 0 },
      ],
      pbs: [
        { id: "p1", date: "2026-08-01", dist: "5k", sec: 1500 },
        { id: "p2", date: "2026-09-10", dist: "5k", sec: 1440 },
        { id: "p3", date: "2026-09-10", dist: "15k", sec: 5000 },
      ],
      tests: [
        { id: "t1", date: "2026-09-12", kind: "Race", km: 10, sec: 3000 },
        { id: "t2", date: "2026-09-13", kind: "Max HR test", peak: 190 },
        { id: "t3", date: "2026-09-14", kind: "Race", km: 7, sec: 2000 },
      ],
      races: [{ id: "r1", date: "2026-11-29", name: "City 10k", km: 10 }, { id: "r2", date: "2027-03-01", name: "Half", km: 21.0975 }],
      circuitLog: [
        { id: "k1", date: "2026-09-15", circuit: "Fire", sec: 600, kg: 10 },
        { id: "k2", date: "2026-09-16", circuit: "Fire", sec: 640 },
      ],
      topSets: [{ id: "ts1", date: "2026-09-18", ex: "Pull-up", kg: 10, reps: 5, rir: 0 }],
    },
    shop: {
      pantry: { "t-rice": { g: 500, exp: "2026-11-30" }, "t-oil": { g: 250 }, "t-gone": { g: 0 }, ghost: { g: 100 } },
      buys: [{ d: "2026-10-01", id: "t-rice", g: 1000, eur: 2.1, bid: "b1" }],
      receipts: [{ at: "2026-10-01", lines: [] }],
      checked: { "t-rice": true },
      prices: { "t-rice": { eur: 2.1, g: 1000, at: "2026-10-01", hist: [{ eur: 2, g: 1000, at: "2026-09-01" }, { eur: 2.1, g: 1000, at: "2026-10-01" }], st: { s1: { eur: 1.9, g: 1000, at: "2026-10-01" } } }, "t-oil": { eur: -1, g: 500, at: "2026-10-01" }, "t-chicken": { eur: 7.5, g: 500 } },
      extras: [{ id: "x1", text: "Bin bags", done: false, eur: 3.99 }, { id: "x2", text: "Detergent", done: true, eur: 5, est: true }],
      range: 7,
    },
  };
}

/** The same state as rows of the old Supabase table `engine_docs`. */
export function legacyDocs(backup: Record<string, unknown>): { path: string; data: unknown }[] {
  const rows: { path: string; data: unknown }[] = [];
  for (const kind of ["settings", "shop", "body", "train"]) if (backup[kind] !== undefined) rows.push({ path: kind, data: backup[kind] });
  for (const kind of ["foods", "recipes", "days", "logm"]) {
    for (const [id, data] of Object.entries((backup[kind] ?? {}) as Record<string, unknown>)) rows.push({ path: `lib/${kind}/${id}`, data });
  }
  return rows;
}
