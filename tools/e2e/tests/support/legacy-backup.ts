/** A SYNTHETIC backup of the old Engine for the import tests: every name and number is made up; nothing comes from a real backup. */
export const FAKE_KEY = "synthetic-placeholder-not-a-key";

const food = (id: string, name: string, kcal: number, p: number, c: number, f: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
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

export function legacyBackup(): Buffer {
  const backup = {
    app: "Engine",
    version: 3,
    exported: "2026-10-05T08:00:00.000Z",
    settings: { onboarded: true, intervals: { athlete: "i0", key: FAKE_KEY }, sleep: { target: 7.5 } },
    foods: {
      "t-rice": food("t-rice", "Riso di prova", 350, 7, 78, 1, { pack: 1000 }),
      "t-chicken": food("t-chicken", "Pollo di prova", 110, 23, 0, 2),
    },
    recipes: {
      "t-bowl": { id: "t-bowl", name: "Ciotola di prova", servings: 2, ingredients: [{ food: "t-rice", g: 200 }, { food: "t-chicken", g: 300 }] },
      "t-half": { id: "t-half", name: "Mezza di prova", servings: 1.5, ingredients: [{ food: "t-rice", g: 100 }] },
    },
    days: {
      "2026-10-01": {
        date: "2026-10-01",
        meals: {
          lunch: [{ id: "it-1", kind: "recipe", ref: "t-bowl", qty: 1, eaten: true }],
          dinner: [{ id: "it-2", kind: "food", ref: "t-rice", qty: 100, eaten: false }, { id: "it-3", kind: "quick", name: "Pizza di prova", m: { kcal: 800, p: 30, c: 90, f: 30 }, eaten: true }],
        },
      },
      "2026-10-02": { date: "2026-10-02", meals: { dinner: [{ id: "it-4", kind: "food", ref: "t-chicken", qty: 150 }] } },
    },
    logm: { "2026-10": { month: "2026-10", days: { "2026-10-01": { weight: 80.4, weightSrc: "man" }, "2026-10-02": { weight: 80.1 } } } },
    body: { w: {}, m: {}, photos: [] },
    train: { goals: [{ id: "gl-1", kind: "weight", target: 76, startVal: 81, start: "2026-09-30", due: "2026-12-31", name: "Taglio di prova" }] },
    shop: { pantry: { "t-rice": { g: 500 } } },
  };
  return Buffer.from(JSON.stringify(backup));
}

/** The same backup with Engine's settings (day types, schedule, preferences): the preview offers the targets and the rest waits in quarantine. */
export function legacyBackupWithSettings(): Buffer {
  const data = JSON.parse(legacyBackup().toString("utf8")) as Record<string, unknown>;
  data["settings"] = {
    onboarded: true,
    intervals: { athlete: "i0", key: FAKE_KEY },
    weight: 70,
    goal: "maintain",
    types: [
      { id: "rest", name: "Riposo", p: 126, c: 175, f: 70 },
      { id: "strength", name: "Forza", p: 140, c: 280, f: 63 },
      { id: "endurance", name: "Resistenza", p: 112, c: 420, f: 63 },
      { id: "hybrid", name: "Ibrido", p: 126, c: 350, f: 63 },
    ],
    intensity: [{ name: "Easy", pct: -8 }, { name: "Moderate", pct: 0 }, { name: "Hard", pct: 10 }, { name: "Max", pct: 20 }],
    carbShare: 80,
    schedule: { mon: { t: "strength", i: 1 }, tue: { t: "endurance", i: 1 }, wed: { t: "rest", i: 1 }, thu: { t: "strength", i: 2 }, fri: { t: "hybrid", i: 1 }, sat: { t: "endurance", i: 2 }, sun: { t: "rest", i: 1 } },
    meals: [{ id: "lunch", name: "Pranzo", on: true, share: 40, kind: "m" }],
    diet: { vegetarian: false, vegan: false },
    avoid: ["pesce"],
    cuisines: ["Italiana"],
    variety: 2,
  };
  return Buffer.from(JSON.stringify(data));
}
