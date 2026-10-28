/**
 * A SYNTHETIC backup of the old Engine for the import screens: every name and number is made up.
 * The names carry the word MARKER so a test can prove that none of them reaches the shareable report.
 */
export const MARKER = "MARKER";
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

/** Two foods, one recipe, one half-portion recipe (quarantined), two days of plan, two weights, one key that must never come out. */
export function syntheticBackup(): Record<string, unknown> {
  return {
    app: "Engine",
    version: 3,
    exported: "2026-10-05T08:00:00.000Z",
    settings: { onboarded: true, intervals: { athlete: "i0", key: FAKE_KEY }, sleep: { target: 7.5 } },
    foods: {
      "t-rice": food("t-rice", `${MARKER} rice`, 350, 7, 78, 1, { pack: 1000 }),
      "t-chicken": food("t-chicken", `${MARKER} chicken`, 110, 23, 0, 2),
    },
    recipes: {
      "t-bowl": { id: "t-bowl", name: `${MARKER} bowl`, servings: 2, ingredients: [{ food: "t-rice", g: 200 }, { food: "t-chicken", g: 300 }] },
      "t-half": { id: "t-half", name: `${MARKER} half`, servings: 1.5, ingredients: [{ food: "t-rice", g: 100 }] },
    },
    days: {
      "2026-10-01": {
        date: "2026-10-01",
        meals: {
          lunch: [{ id: "it-1", kind: "recipe", ref: "t-bowl", qty: 1, eaten: true }],
          dinner: [{ id: "it-2", kind: "food", ref: "t-rice", qty: 100, eaten: false }, { id: "it-3", kind: "quick", name: `${MARKER} pizza`, m: { kcal: 800, p: 30, c: 90, f: 30 }, eaten: true }],
        },
      },
      "2026-10-02": { date: "2026-10-02", meals: { dinner: [{ id: "it-4", kind: "food", ref: "t-chicken", qty: 150 }] } },
    },
    logm: { "2026-10": { month: "2026-10", days: { "2026-10-01": { weight: 80.4, weightSrc: "man" }, "2026-10-02": { weight: 80.1 } } } },
    body: { w: {}, m: {}, photos: [] },
    train: { goals: [{ id: "gl-1", kind: "weight", target: 76, startVal: 81, start: "2026-09-30", due: "2026-12-31", name: `${MARKER} cut` }] },
    shop: { pantry: { "t-rice": { g: 500 } } },
  };
}
