import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { foodFromData, planItemFromData, recipeFromData } from "./domain-records";
import { canonicalJson } from "./json";
import { LEGACY_NAMESPACE, legacyRecordId, pathKey, sha1, uuidV5 } from "./legacy-ids";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { foodPriceFromData, shoppingExtraFromData } from "./price-records";
import type { LegacyRecord } from "./legacy-plan";
import { validateRecord } from "./record";
import { FAKE_KEY, legacyBackup, legacyDocs } from "./test-support/legacy-fixture";
import { stamp } from "./test-support/fixtures";
import { bodyMeasurementFromData } from "./measure-records";
import { activityFromData } from "./activity-records";
import { icuRecordId, icuToRecords } from "./icu-records";
import { personalRecordFromData, recordDismissalFromData } from "./record-records";
import { dailyWellnessFromData } from "./wellness-records";
import { sorenessIdFor } from "./lifestyle-records";
import { ATHLETE_PROFILE_ID, profileFromData } from "./profile-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { goalFromData, mealLogFromData, plannedWorkoutFromData, weighInFromData } from "./training-records";

const plan = (raw: unknown = legacyBackup(), options = {}): LegacyImportPlan => {
  const p = planLegacyImport(raw, options);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};
const byPath = (p: LegacyImportPlan, collection: string, path: string): LegacyRecord | undefined => p.records.find((r) => r.collection === collection && r.legacyPath === path);
const data = (r: LegacyRecord | undefined): unknown => {
  if (r === undefined) throw new Error("record not planned");
  return r.data;
};
const reasonOf = (p: LegacyImportPlan, path: string): string | undefined => p.quarantine.find((q) => q.path === path)?.reason;
const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("deterministic ids", () => {
  it("UUID v5 matches the published example (RFC 9562 appendix A.4: DNS namespace, www.example.com)", () => {
    expect(uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("SHA-1 equals the platform's (second road) on any text", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: "binary", maxLength: 300 }), async (text) => {
        const bytes = new TextEncoder().encode(text);
        expect(hex(sha1(bytes))).toBe(hex(new Uint8Array(await crypto.subtle.digest("SHA-1", bytes))));
      }),
      { numRuns: 200 },
    );
  });

  it("the same legacy path gives the same id, a different path or collection another one", () => {
    expect(legacyRecordId("foods", "foods/a")).toBe(legacyRecordId("foods", "foods/a"));
    expect(legacyRecordId("foods", "foods/a")).not.toBe(legacyRecordId("foods", "foods/b"));
    expect(legacyRecordId("plan_items", "days/x")).not.toBe(legacyRecordId("meal_log", "days/x"));
    expect(LEGACY_NAMESPACE).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("planLegacyImport: the file", () => {
  it("is pure: the same input gives the same plan, and the input is not changed", () => {
    const input = legacyBackup();
    const before = canonicalJson(JSON.parse(JSON.stringify(input)));
    expect(plan(input)).toEqual(plan(legacyBackup()));
    expect(canonicalJson(JSON.parse(JSON.stringify(input)))).toBe(before);
  });

  it("reads the backup text, the device copy without envelope and the engine_docs rows alike", () => {
    const full = plan();
    expect(plan(JSON.stringify(legacyBackup())).records).toEqual(full.records);
    const deviceCopy: Record<string, unknown> = legacyBackup();
    for (const envelope of ["app", "version", "exported"]) delete deviceCopy[envelope];
    expect(plan(deviceCopy, { stockDay: "2026-10-05" }).records).toEqual(full.records);
    expect(plan(legacyDocs(legacyBackup()), { stockDay: "2026-10-05" }).records).toEqual(full.records);
  });

  it("refuses what is not an Engine backup, broken JSON and a newer version, with a reason", () => {
    expect(planLegacyImport("{nope")).toMatchObject({ ok: false, error: { code: "malformed-json" } });
    expect(planLegacyImport(42)).toMatchObject({ ok: false, error: { code: "not-engine" } });
    expect(planLegacyImport({ hello: 1 })).toMatchObject({ ok: false, error: { code: "not-engine" } });
    expect(planLegacyImport({ ...legacyBackup(), version: 4 })).toMatchObject({ ok: false, error: { code: "unsupported-version" } });
    expect(planLegacyImport({ ...legacyBackup(), version: "3" })).toMatchObject({ ok: false, error: { code: "unsupported-version" } });
  });

  it("every planned record is valid for the store with the domain schemas, and ids are unique", () => {
    const p = plan();
    for (const r of p.records) {
      const checked = validateRecord({ collection: r.collection, id: r.id, data: r.data, hlc: stamp(1), deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS);
      expect(checked.ok, `${r.collection} ${r.legacyPath}`).toBe(true);
      // Every id is the UUID v5 of the legacy path, except an activity recorded by intervals.icu (it takes the id the
      // intervals.icu import gives it) and the profile (one per user, under its fixed id).
      if (r.collection === "profile") expect(r.id).toBe(ATHLETE_PROFILE_ID);
      else if (r.collection === "soreness_days") expect(r.id).toBe(sorenessIdFor((r.data as { day: string }).day));
      else if (!(r.collection === "activities" && (r.data as { source: string }).source === "intervals")) expect(r.id).toBe(legacyRecordId(r.collection, r.legacyPath));
      expect((r.data as { id: string }).id).toBe(r.id);
    }
    expect(new Set(p.records.map((r) => `${r.collection}/${r.id}`)).size).toBe(p.records.length);
    expect(p.counts).toEqual({ foods: 8, recipes: 2, plan_items: 6, meal_log: 4, stock_movements: 2, weigh_ins: 3, goals: 1, planned_workouts: 2, food_prices: 1, shopping_extras: 2, body_measurements: 5, activities: 6, personal_records: 9, record_dismissals: 1, daily_wellness: 1, profile: 1, nutrition_targets: 0, supplements: 0, supplement_intakes: 0, daily_steps: 0, soreness_days: 1 });
  });

  it("never lets a key of the file out: settings keys are stripped from every payload", () => {
    const p = plan();
    expect(JSON.stringify(p)).not.toContain(FAKE_KEY);
    expect(p.warnings.some((w) => w.path === "settings" && w.message.includes("API keys"))).toBe(true);
  });
});

describe("planLegacyImport: prices and extras", () => {
  const p = plan();
  const prices = p.records.filter((r) => r.collection === "food_prices");
  const extras = p.records.filter((r) => r.collection === "shopping_extras");

  it("the usual price of a food becomes a confirmed user price per the same quantity, in cents", () => {
    expect(prices).toHaveLength(1);
    const read = foodPriceFromData(prices[0]?.data);
    expect(read.ok && read.value.price).toMatchObject({ money: { minor: 210, currency: "EUR" }, per: { amount: 1000, unit: "g" }, source: "user", confirmed: true, asOf: "2026-10-01" });
    expect(read.ok && read.value.foodId).toBe(byPath(p, "foods", "foods/t-rice")?.id);
  });
  it("a negative price and a price without a day are quarantined whole; history and store prices are reported, not imported", () => {
    const reasons = Object.fromEntries(p.quarantine.map((q) => [q.path, q.reason]));
    expect(reasons["shop/prices/t-oil"]).toContain("not valid");
    expect(reasons["shop/prices/t-chicken"]).toContain("no valid day");
    expect(p.warnings.filter((w) => w.path === "shop/prices/t-rice").map((w) => w.message).join(" ")).toMatch(/per-store prices[\s\S]*price history/);
  });
  it("an extra keeps its name; a typed price is the expected price, an old estimate is not imported as a price", () => {
    expect(extras).toHaveLength(2);
    const read = extras.map((r) => shoppingExtraFromData(r.data)).flatMap((r) => (r.ok ? [r.value] : []));
    expect(read.find((e) => e.name === "Bin bags")).toMatchObject({ expectedPrice: { minor: 399, currency: "EUR" } });
    expect(read.find((e) => e.name === "Detergent")?.expectedPrice).toBeUndefined();
    expect(p.warnings.some((w) => w.path === "shop/extras/1" && w.message.includes("estimate"))).toBe(true);
  });
  it("neither prices nor extras are left in quarantine as «no collection yet»", () => {
    expect(p.quarantine.filter((q) => q.reason.includes("no Sinew collection yet") && (q.path.startsWith("shop/prices") || q.path.startsWith("shop/extras")))).toEqual([]);
  });
});

describe("planLegacyImport: foods", () => {
  const p = plan();
  const food = (id: string) => {
    const read = foodFromData(data(byPath(p, "foods", `foods/${id}`)));
    if (!read.ok) throw new Error(read.error);
    return read.value;
  };

  it("keeps an aisle the athlete chose and drops the one the old Engine only guessed", () => {
    expect(food("t-chicken")).toMatchObject({ aisle: "meat", aisleBy: "user" });
    expect(food("t-oil")).toMatchObject({ aisle: null, aisleBy: null });
  });

  it("maps the nutrients per 100, keeping unknown as null and a typed 0 as 0", () => {
    const rice = food("t-rice");
    expect(rice.per100).toEqual({ kcal: 350, protein: 7, carbs: 78, fat: 1, fibre: 1.4, sugars: null, saturated: 0.2, salt: 0 });
    expect(rice.packSize).toEqual({ amount: 1000, unit: "g" });
    expect(food("t-chicken").per100.fibre).toBeNull();
    expect(p.unmapped).toContainEqual({ part: "foods.per", field: "mg", count: 1 });
  });

  it("keeps the source: an AI estimate stays an unconfirmed estimate, a label read stays a label", () => {
    expect(food("t-yogurt")).toMatchObject({ source: "ai-estimate", confirmed: false });
    expect(food("t-bar")).toMatchObject({ source: "open-food-facts", barcode: "8000000000017" });
    expect(food("t-crackers")).toMatchObject({ source: "label", barcode: null });
    expect(p.warnings).toContainEqual({ path: "foods/t-crackers", message: 'barcode "123" is not 8/12/13/14 digits: not imported' });
    expect(food("t-oil").basis).toBe("ml");
    expect(food("t-eggs")).toMatchObject({ source: "user", pieceSize: { amount: 60, unit: "g" } });
  });

  it("quarantines an impossible food, imports a bin entry only when used, skips an unused one", () => {
    expect(reasonOf(p, "foods/t-bad")).toBe("food: macros-exceed-100");
    expect(byPath(p, "foods", "foods/t-old")).toBeDefined();
    expect(p.warnings.some((w) => w.path === "foods/t-old")).toBe(true);
    expect(byPath(p, "foods", "foods/t-bin")).toBeUndefined();
    expect(p.skipped).toContainEqual({ path: "foods/t-bin", reason: "in the old Engine's bin and used by nothing" });
  });

  it("a food the old Engine marked builtin needs an explicit source; reference foods resolve built-in ids", () => {
    const backup = legacyBackup();
    (backup["foods"] as Record<string, unknown>)["t-ref"] = { id: "t-ref", name: "Ref", unit: "g", per: { kcal: 100, p: 1, c: 1, f: 1 }, source: "builtin" };
    expect(reasonOf(plan(backup), "foods/t-ref")).toContain("has no Sinew equivalent");
    expect(byPath(plan(backup, { builtinFoodSource: "label" }), "foods", "foods/t-ref")).toBeDefined();
    const pasta = { pasta: { id: "pasta", name: "Pasta", unit: "g", per: { kcal: 359, p: 13, c: 71, f: 1.5 }, source: "builtin" } };
    const withRef = plan(legacyBackup(), { referenceFoods: pasta, builtinFoodSource: "label" });
    expect(byPath(withRef, "recipes", "recipes/t-tonno")).toBeDefined();
    expect(byPath(withRef, "plan_items", "days/2026-10-02/snack/it-5")).toBeDefined();
  });
});

describe("planLegacyImport: recipes, plan and log", () => {
  const p = plan();
  const foodId = (legacy: string) => legacyRecordId("foods", `foods/${legacy}`);

  it("maps a recipe to the imported foods, with method and time", () => {
    const read = recipeFromData(data(byPath(p, "recipes", "recipes/t-bowl")));
    expect(read.ok && read.value).toMatchObject({
      name: "Test bowl",
      servings: 2,
      method: "Mix.",
      timeMinutes: 20,
      ingredients: [
        { foodId: foodId("t-rice"), quantity: { amount: 200, unit: "g" } },
        { foodId: foodId("t-chicken"), quantity: { amount: 300, unit: "g" } },
        { foodId: foodId("t-oil"), quantity: { amount: 10, unit: "ml" } },
      ],
    });
  });

  it("adds a repeated ingredient, drops a 0 g one, and quarantines fractional portions and missing foods", () => {
    const dup = recipeFromData(data(byPath(p, "recipes", "recipes/t-dup")));
    expect(dup.ok && dup.value.ingredients).toEqual([{ foodId: foodId("t-rice"), quantity: { amount: 80, unit: "g" } }]);
    expect(reasonOf(p, "recipes/t-half")).toBe("servings: 1.5 is not a whole number of portions");
    expect(reasonOf(p, "recipes/t-tonno")).toContain('food "pasta" is not in the file');
    expect(reasonOf(p, "days/2026-10-02/snack/it-5")).toContain('recipe "t-tonno" is quarantined');
  });

  it("a plan item keeps day, slot, lock and quantity in the food's unit; an eaten one is also logged and linked", () => {
    const lunch = planItemFromData(data(byPath(p, "plan_items", "days/2026-10-01/lunch/it-1")));
    expect(lunch.ok && lunch.value).toMatchObject({ day: "2026-10-01", slot: "lunch", locked: true, ref: { kind: "recipe", servings: 1 } });
    const rice = planItemFromData(data(byPath(p, "plan_items", "days/2026-10-01/dinner/it-2")));
    expect(rice.ok && rice.value).toMatchObject({ ref: { kind: "food", foodId: foodId("t-rice"), quantity: { amount: 100, unit: "g" } } });
    expect(rice.ok && rice.value.locked).toBeUndefined();
    const log = mealLogFromData(data(byPath(p, "meal_log", "days/2026-10-01/lunch/it-1")));
    expect(log.ok && log.value.plannedItemId).toBe(legacyRecordId("plan_items", "days/2026-10-01/lunch/it-1"));
    expect(byPath(p, "meal_log", "days/2026-10-01/dinner/it-2")).toBeUndefined();
  });

  it("a calories-only quick add becomes a planned treat (free energy, declared); an eaten one is also logged as free energy, macros not typed stay unknown", () => {
    const planned = planItemFromData(data(byPath(p, "plan_items", "days/2026-10-01/dinner/it-3")));
    expect(planned.ok && planned.value.ref).toEqual({ kind: "free", free: { kcal: 800, protein: 30, carbs: 90, fat: 30, source: "declared", label: "Pizza" } });
    const logged = mealLogFromData(data(byPath(p, "meal_log", "days/2026-10-01/dinner/it-3")));
    expect(logged.ok && logged.value).toMatchObject({ free: { kcal: 800, source: "declared" }, plannedItemId: legacyRecordId("plan_items", "days/2026-10-01/dinner/it-3") });
    expect(reasonOf(p, "days/2026-10-01/dinner/it-3")).toBeUndefined();
    const raw = legacyBackup() as { days: Record<string, { meals: Record<string, unknown[]> }> };
    raw.days["2026-10-01"]!.meals["snack"] = [
      { id: "q-kcal-only", kind: "quick", name: "Bar", m: { kcal: 200 }, eaten: false },
      { id: "q-zero", kind: "quick", name: "Nothing", m: { kcal: 0 } },
      { id: "q-huge", kind: "quick", name: "Huge", m: { kcal: 50000 } },
      { id: "q-none", kind: "quick" },
    ];
    const q = plan(raw);
    const bar = planItemFromData(data(byPath(q, "plan_items", "days/2026-10-01/snack/q-kcal-only")));
    expect(bar.ok && bar.value.ref).toEqual({ kind: "free", free: { kcal: 200, protein: null, carbs: null, fat: null, source: "declared", label: "Bar" } });
    expect(byPath(q, "meal_log", "days/2026-10-01/snack/q-kcal-only")).toBeUndefined();
    for (const id of ["q-zero", "q-huge", "q-none"]) expect(reasonOf(q, `days/2026-10-01/snack/${id}`)).toContain("quick add");
  });

  it("quarantines day settings and a changed recipe snapshot, never inventing a food", () => {
    expect(reasonOf(p, "days/2026-10-02#settings")).toBe("day settings without a Sinew field: override");
    expect(p.quarantine.find((q) => q.path === "days/2026-10-03/lunch/it-6#snap")?.payload).toMatchObject({ sv: 2 });
  });

  it("turns the pantry level into one opening correction per food on the export day", () => {
    expect(data(byPath(p, "stock_movements", "shop/pantry/t-rice"))).toMatchObject({ kind: "correction-add", day: "2026-10-05", foodId: foodId("t-rice"), quantity: { amount: 500, unit: "g" } });
    expect(data(byPath(p, "stock_movements", "shop/pantry/t-oil"))).toMatchObject({ quantity: { amount: 250, unit: "ml" } });
    expect(p.skipped).toContainEqual({ path: "shop/pantry/t-gone", reason: "nothing in stock" });
    expect(reasonOf(p, "shop/pantry/ghost")).toContain('food "ghost" is not in the file');
    expect(p.unmapped).toContainEqual({ part: "shop.pantry", field: "exp", count: 1 });
    expect(plan(legacyBackup(), { stockDay: "2026-10-06" }).records.find((r) => r.collection === "stock_movements")?.data).toMatchObject({ day: "2026-10-06" });
  });
});

describe("planLegacyImport: body, training and the rest", () => {
  const p = plan();
  const weigh = (day: string) => {
    const read = weighInFromData(data(byPath(p, "weigh_ins", `weigh_ins/${day}`)));
    if (!read.ok) throw new Error(read.error);
    return read.value;
  };

  it("one weigh-in a day with its origin; the daily log wins over the setup weights", () => {
    expect(weigh("2026-10-01")).toMatchObject({ weightKg: 80.4, bodyFatPercent: 18, source: "manual" });
    expect(weigh("2026-10-04")).toMatchObject({ weightKg: 80, source: "intervals" });
    expect(weigh("2026-09-30")).toMatchObject({ weightKg: 81, source: "manual" });
    expect(p.skipped.find((s) => s.path === "body/w/2026-10-01")?.reason).toContain("superseded");
  });

  it("an estimated weight stays out, a weight of unknown origin only on request", () => {
    expect(reasonOf(p, "logm/2026-10/2026-10-03#weight")).toContain("estimated weight");
    expect(reasonOf(p, "logm/2026-10/2026-10-02#weight")).toContain("without a known origin");
    const manual = plan(legacyBackup(), { unknownWeightSource: "manual" });
    expect(data(byPath(manual, "weigh_ins", "weigh_ins/2026-10-02"))).toMatchObject({ weightKg: 80.1, source: "manual" });
    expect(manual.warnings.some((w) => w.path === "logm/2026-10/2026-10-02#weight")).toBe(true);
  });

  it("planned sessions keep their intervals.icu link; a rest marker is not a session", () => {
    const sessions = p.records.filter((r) => r.collection === "planned_workouts").map((r) => plannedWorkoutFromData(r.data));
    expect(sessions.map((s) => s.ok && s.value)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: "Easy run", sport: "Run", script: "- 45m Z2", durationSeconds: 2700, source: "intervals", externalId: "123", sync: "in-sync" }),
        expect.objectContaining({ title: "Pull day", sport: "Calisthenics", source: "local", sync: "local-only" }),
      ]),
    );
    expect(p.skipped.some((s) => s.reason === "rest day marker, not a session")).toBe(true);
  });

  it("old race rows are not imported and the report says so one by one (race module removed 24/12/2026)", () => {
    expect(p.skipped.filter((n) => n.path.startsWith("train/races/")).map((n) => [n.path, n.reason])).toEqual([
      ["train/races/0", "not imported (race module removed)"],
      ["train/races/1", "not imported (race module removed)"],
    ]);
    expect(p.quarantine.some((q) => q.path.startsWith("train/races"))).toBe(false);
  });

  it("only body goals fit a Sinew goal; the rest is quarantined with the reason", () => {
    const goal = goalFromData(data(byPath(p, "goals", "train/goals/gl-1")));
    expect(goal.ok && goal.value).toMatchObject({ kind: "weight", direction: "decrease", target: 76, unit: "kg", startValue: 81, startDay: "2026-09-30", deadline: "2026-12-31" });
    expect(reasonOf(p, "train/goals/gl-2")).toContain("VDOT");
    expect(reasonOf(p, "train/tests/t2")).toContain("running test");
  });

  it("the functions the user removed are reported as discarded, not imported", () => {
    expect(p.discarded.map((d) => d.path).sort()).toEqual(["foods/t-chicken.stores", "logm/2026-10/2026-10-04.naps", "settings.feat.battery", "settings.player.pushCount", "settings.sleep", "shop/receipts"]);
    const settings = p.quarantine.find((q) => q.path === "settings#other")?.payload as Record<string, unknown>;
    expect(settings["sleep"]).toBeUndefined();
    expect(settings["feat"]).toEqual({ journal: true });
    expect(settings["player"]).toEqual({ voice: 0.8 });
  });

  it("the old live player's recordings and past purchases wait in quarantine; the readings of the day are not left behind in the log entry", () => {
    expect(p.quarantine.find((q) => q.path === "logm/2026-10/2026-10-04#log")).toBeUndefined();
    expect(reasonOf(p, "logm/2026-10/2026-10-05/wsess/0")).toContain("old live player");
    expect(reasonOf(p, "shop/buys/0")).toContain("past purchase");
    expect(p.skipped).toContainEqual({ path: "shop/checked", reason: "state of the old shopping screen, not data" });
  });
});

describe("planLegacyImport: body measurements", () => {
  const p = plan();
  const measure = (path: string) => {
    const read = bodyMeasurementFromData(data(byPath(p, "body_measurements", path)));
    if (!read.ok) throw new Error(read.error);
    return read.value;
  };
  const withMeasures = (m: unknown) => plan({ ...legacyBackup(), body: { m } });

  it("one record per site and day, in cm, with the site names of Sinew and a deterministic id", () => {
    expect(measure("body/m/2026-10-01#waist")).toMatchObject({ day: "2026-10-01", site: "waist", value: 80, unit: "cm", provenance: "measured", source: "user" });
    expect(measure("body/m/2026-10-01#armR")).toMatchObject({ site: "arm-right", value: 33.5 });
    expect(measure("body/m/2026-10-08#neck")).toMatchObject({ site: "neck", value: 37.5 });
    expect(byPath(p, "body_measurements", "body/m/2026-10-01#hips")?.id).toBe(legacyRecordId("body_measurements", "body/m/2026-10-01#hips"));
    expect(p.quarantine.filter((q) => q.path.startsWith("body/m/"))).toEqual([]);
  });

  it("an empty site is left out as the old sheet left it out, not imported as 0", () => {
    expect(p.skipped).toContainEqual({ path: "body/m/2026-10-01#calf", reason: "empty value: the old Engine did not show it" });
    expect(p.records.some((r) => r.legacyPath === "body/m/2026-10-01#calf")).toBe(false);
  });

  it("what does not map stays in quarantine with its payload and a reason", () => {
    const q = withMeasures({
      "2026-10-01": { waist: 80, biceps: 35, hips: "wide", chest: 9999, neck: -4, calf: null, thighR: "" },
      "not-a-day": { waist: 70 },
      "2026-10-02": 5,
      "2026-02-30": { waist: 70 },
    });
    expect(q.records.filter((r) => r.collection === "body_measurements").map((r) => r.legacyPath)).toEqual(["body/m/2026-10-01#waist"]);
    expect(reasonOf(q, "body/m/2026-10-01#biceps")).toContain("did not offer");
    expect(reasonOf(q, "body/m/2026-10-01#hips")).toContain("not a number");
    expect(reasonOf(q, "body/m/2026-10-01#chest")).toContain("invalid-value");
    expect(reasonOf(q, "body/m/2026-10-01#neck")).toContain("invalid-value");
    expect(reasonOf(q, "body/m/not-a-day")).toContain("not a calendar day");
    expect(reasonOf(q, "body/m/2026-02-30")).toContain("not a calendar day");
    expect(reasonOf(q, "body/m/2026-10-02")).toContain("not a set");
    expect(q.quarantine.find((x) => x.path === "body/m/2026-10-01#chest")?.payload).toBe(9999);
    expect(q.skipped.map((x) => x.path).filter((x) => x.startsWith("body/m/")).sort()).toEqual(["body/m/2026-10-01#calf", "body/m/2026-10-01#thighR"]);
  });

  it("a body document with junk instead of measurements imports none and throws nothing", () => {
    expect(withMeasures("junk").counts.body_measurements).toBe(0);
    expect(withMeasures([1, 2]).counts.body_measurements).toBe(0);
  });

  it("the ids are the same on every plan, so importing again finds the same records", () => {
    const ids = (x: LegacyImportPlan) => x.records.filter((r) => r.collection === "body_measurements").map((r) => r.id);
    expect(ids(plan())).toEqual(ids(plan()));
    expect(new Set(ids(p)).size).toBe(5);
  });

  it("parity: every value the old sheet shows is imported, and the cm add up (80+95+33.5+79.5+37.5)", () => {
    expect(p.parity.find((c) => c.name === "measurements: shown by the old Engine = imported")).toMatchObject({ legacy: 5, imported: 5, matches: true });
    expect(p.parity.find((c) => c.name === "measurements: sum of cm")).toMatchObject({ legacy: 325.5, imported: 325.5, matches: true });
    const q = withMeasures({ "2026-10-01": { waist: 80, chest: 9999 } });
    expect(q.parity.find((c) => c.name === "measurements: shown by the old Engine = imported + quarantined")).toMatchObject({ legacy: 2, imported: 2, matches: true });
    expect(q.parity.find((c) => c.name === "measurements: shown by the old Engine = imported")).toMatchObject({ legacy: 2, imported: 1, matches: false });  });
});

describe("planLegacyImport: done sessions", () => {
  const p = plan();
  const activities = p.records.filter((r) => r.collection === "activities").map((r) => {
    const read = activityFromData(r.data);
    if (!read.ok) throw new Error(read.error);
    return { path: r.legacyPath, id: r.id, a: read.value };
  });
  const at = (wid: string) => activities.find((x) => x.path.endsWith(`/workouts/${wid}`));
  const day4 = "logm/2026-10/2026-10-04";
  const day5 = "logm/2026-10/2026-10-05";

  it("a session ticked off by hand is a manual activity with its own measurements in SI units, null where unknown", () => {
    const w1 = at("w1");
    expect(w1?.path).toBe(`${day4}/workouts/w1`);
    expect(w1?.a).toEqual({ id: w1?.id, source: "manual", sport: "running", day: "2026-10-04", durationSeconds: 2400, distanceMeters: 7000, avgHeartRate: 150, energyKcal: 480 });
    expect(at("w10")?.a).toEqual({ id: at("w10")?.id, source: "manual", sport: "Yoga", day: "2026-10-05", durationSeconds: 1500 });
  });

  it("a session recorded with the old live player is an app activity, its recording stays in quarantine", () => {
    expect(at("w2")?.a).toMatchObject({ source: "app", sport: "Calisthenics", durationSeconds: 2700 });
    expect(reasonOf(p, `${day5}/wsess/1`)).toContain("old live player");
    expect(p.quarantine.find((q) => q.path === `${day5}/wsess/0`)?.payload).toMatchObject({ id: "ws1" });
  });

  it("a device recording keeps the id of the intervals.icu import, so reading intervals.icu later never doubles it", () => {
    const w3 = at("w3");
    expect(w3?.id).toBe(icuRecordId("intervals:activity:i9001"));
    expect(w3?.a).toMatchObject({ source: "intervals", sport: "running", durationSeconds: 3000, distanceMeters: 10200, elevationGainMeters: 80, avgHeartRate: 155, energyKcal: 640 });
    // Merged recordings: one session, one activity, the first device recording; the others are reported.
    expect(at("w4")?.id).toBe(icuRecordId("intervals:activity:i9002"));
    expect(p.warnings.some((w) => w.path.endsWith("/workouts/w4") && w.message.includes("2 intervals.icu recordings"))).toBe(true);
  });

  it("reading the same activity from intervals.icu afterwards gives the same id: one session, not two", () => {
    const read = icuToRecords(
      { activities: [{ id: "i9001", start_date_local: "2026-10-05T07:10:00", type: "Run", moving_time: 3000, distance: 10200 }] },
      { importWeight: false, ownExternalIds: new Set(), plan: [], weighIns: [] },
    );
    if (!read.ok) throw new Error(read.error);
    expect(read.value.activities.map((x) => x.activity.id)).toEqual([at("w3")?.id]);
  });

  it("never invents: no minutes, an intervals.icu session without its id, the same recording twice, a rest marker", () => {
    expect(reasonOf(p, `${day5}/workouts/w6`)).toContain("without a duration");
    expect(reasonOf(p, `${day5}/workouts/w8`)).toContain("without its activity id");
    expect(reasonOf(p, `${day5}/workouts/w9`)).toContain("twice");
    expect(p.skipped).toContainEqual({ path: `${day5}/workouts/w5`, reason: "rest day marker, not a session" });
    expect(p.records.filter((r) => r.collection === "activities")).toHaveLength(6);
  });

  it("a heart rate the domain refuses is left out and reported, the session stays", () => {
    expect(at("w7")?.a).toEqual({ id: at("w7")?.id, source: "manual", sport: "swimming", day: "2026-10-05", durationSeconds: 1800 });
    expect(p.warnings.find((w) => w.path.endsWith("/workouts/w7"))?.message).toContain("hr left out");
  });

  it("each session has ONE source: no two activities share a day, sport and legacy session", () => {
    expect(new Set(activities.map((x) => x.id)).size).toBe(activities.length);
    expect(p.unmapped.find((u) => u.part === "logm.workouts" && u.field === "pw")).toMatchObject({ count: 1 });
  });

  it("a refused suggestion of the old player becomes a Sinew refusal; an accepted or open one does not", () => {
    const refusals = p.records.filter((r) => r.collection === "record_dismissals").map((r) => recordDismissalFromData(r.data));
    expect(refusals.map((x) => x.ok && x.value)).toEqual([expect.objectContaining({ subject: "Pull-up", kind: "max-reps", value: 13 })]);
  });
});

describe("planLegacyImport: measured results", () => {
  const p = plan();
  const records = p.records.filter((r) => r.collection === "personal_records").map((r) => {
    const read = personalRecordFromData(r.data);
    if (!read.ok) throw new Error(read.error);
    return { path: r.legacyPath, r: read.value };
  });
  const summary = records.map(({ r }) => `${r.subject}|${r.kind}|${r.value}${r.unit}|${r.day}`).sort();

  it("maps calisthenics tests, running bests, a race and a circuit, keeping the measured value and unit", () => {
    expect(summary).toEqual([
      "10 km|best-time|3000s|2026-09-12",
      "5 km|best-time|1440s|2026-09-10",
      "5 km|best-time|1500s|2026-08-01",
      "Dip 1RM|max-load|40kg|2026-09-20",
      "Fire|best-time|600s|2026-09-15",
      "L-sit|longest-hold|30s|2026-09-21",
      "Pull-up 3RM|max-load|20kg|2026-09-20",
      "Pull-up|max-reps|10reps|2026-09-01",
      "Pull-up|max-reps|12reps|2026-09-20",
    ]);
    expect(records.find((x) => x.path === "train/calis/c4")?.r.context).toBe("added weight");
    expect(records.find((x) => x.path === "train/circuitLog/k1")?.r.context).toBe("with +10 kg");
  });

  it("keeps only what was a record when logged, in date order; the rest is skipped with the value it did not beat", () => {
    expect(p.skipped.find((n) => n.path === "train/calis/c3")?.reason).toContain("not better than the best so far");
    expect(p.skipped.find((n) => n.path === "train/circuitLog/k2")?.reason).toContain("Fire");
  });

  it("no estimated maximum is stored or computed: top sets (ranked by the old e1RM) wait in quarantine", () => {
    expect(reasonOf(p, "train/topSets/ts1")).toContain("not a measured maximum");
    expect(JSON.stringify(p.records.filter((r) => r.collection === "personal_records"))).not.toMatch(/e1rm|estimated/i);
  });

  it("quarantines what is not a record with a one-line reason and the original row", () => {
    for (const [path, part] of [["train/calis/c7", "Handstand test"], ["train/calis/c8", "above 0"], ["train/pbs/p3", "15k"], ["train/tests/t3", "7 km"]] as const) {
      const reason = reasonOf(p, path);
      expect(reason, path).toContain(part);
      expect(reason?.includes("\n")).toBe(false);
    }
    expect(p.quarantine.find((q) => q.path === "train/pbs/p3")?.payload).toEqual({ id: "p3", date: "2026-09-10", dist: "15k", sec: 5000 });
  });

  it("is idempotent in ids: the same file gives the same record ids", () => {
    expect(plan().records.filter((r) => r.collection === "personal_records").map((r) => r.id)).toEqual(p.records.filter((r) => r.collection === "personal_records").map((r) => r.id));
  });
});

describe("planLegacyImport: hostile training data", () => {
  const withTrain = (train: unknown, days: unknown = {}) => ({ app: "Engine", version: 3, exported: "2026-10-05T08:00:00.000Z", train, logm: { "2026-10": { days } } });
  const sound = (raw: unknown) => {
    const p = plan(raw);
    for (const r of p.records) expect(validateRecord({ collection: r.collection, id: r.id, data: r.data, hlc: stamp(1), deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(p.parity.filter((x) => x.name.startsWith("train results") || x.name.startsWith("done sessions")).every((x) => x.matches || x.name.endsWith("total minutes"))).toBe(true);
    return p;
  };

  it("lists of the wrong type, rows that are not objects, huge or text numbers and repeated ids never throw and never invent", () => {
    const p = sound(
      withTrain(
        { calis: "all", pbs: [1, null, "x", { date: "2026-13-01", dist: "5k", sec: 1 }, { date: "2026-09-01", dist: "5k", sec: "25:00" }, { id: "__proto__", date: "2026-09-01", dist: "5k", sec: 1e308 }], tests: {}, circuitLog: [{ date: "2026-09-01", circuit: "A", sec: "1500,5" }, { date: "2026-09-01", circuit: "A", sec: "1500,5" }], topSets: null },
        { "2026-10-01": { workouts: { a: 1 }, wsess: [null, { id: 1, rec: [{ no: true, k: "reps", ex: "X", val: "9" }, { no: true, k: "reps", ex: "X", val: -2 }, 7] }] }, "2026-10-02": { workouts: [null, 3, { sport: "Run", min: "1e400" }, { sport: "Run", min: 1e308 }, { sport: "Run", min: "45,5", km: -4 }] } },
      ),
    );
    expect(p.quarantine.find((q) => q.path === "train/calis")?.reason).toContain("training data");
    expect(p.quarantine.some((q) => q.path === "logm/2026-10/2026-10-01/workouts" && q.reason.includes("not a list"))).toBe(true);
    // "25:00" is a clock, not a number: never guessed. 1e308 s is a number the domain accepts as a time: a record, never a crash.
    expect(p.records.filter((r) => r.collection === "personal_records").map((r) => (r.data as { value: number }).value)).toContain(1500.5);
    expect(p.records.filter((r) => r.collection === "activities")).toHaveLength(1);
    expect(p.records.filter((r) => r.collection === "record_dismissals")).toHaveLength(1);
  });
});

describe("planLegacyImport: parity", () => {
  it("the done sessions and the results of the synthetic file are all accounted for (hand-counted)", () => {
    const parity = plan().parity;
    // 10 legacy sessions: 6 activities + 3 in quarantine + 1 rest marker. 17 results: 9 records + 2 not records + 6 in quarantine.
    expect(parity.find((x) => x.name.startsWith("done sessions: old sessions"))).toMatchObject({ legacy: 10, imported: 10, matches: true });
    expect(parity.find((x) => x.name === "train results: old rows = records + not-a-record + quarantined")).toMatchObject({ legacy: 17, imported: 17, matches: true });
    // Minutes by hand: 40 + 45 + 50 + 30 + 30 + 25 (w6 has none, w8 and w9 are quarantined, rest excluded) = 220; quarantined w8 (20) and w9 (50) are not imported.
    expect(parity.find((x) => x.name === "done sessions: total minutes")).toMatchObject({ legacy: 290, imported: 220, matches: false });
  });

  const p = plan();
  const named = (name: string) => p.parity.find((c) => c.name === name);

  it("every visible food, recipe and plan item is accounted for", () => {
    expect(named("foods: visible in the old Engine = imported + quarantined")).toMatchObject({ legacy: 8, imported: 8, matches: true });
    expect(named("recipes: visible in the old Engine = imported + quarantined")).toMatchObject({ legacy: 4, imported: 4, matches: true });
    expect(named("plan: old items = plan items + quarantined items")).toMatchObject({ legacy: 7, imported: 7, matches: true });
    expect(named("foods: visible in the old Engine = imported")).toMatchObject({ legacy: 8, imported: 7, matches: false });
  });

  it("items of a day whose key is not a calendar day are accounted for by the day's quarantine entry, not reported as missing", () => {
    const raw = legacyBackup() as { days: Record<string, unknown> };
    raw.days["2026-02-30"] = { meals: { lunch: [{ id: "a", kind: "food", ref: "t-rice", qty: 100 }, { id: "b", kind: "food", ref: "t-rice", qty: 50 }] } };
    const q = plan(raw);
    expect(q.quarantine.some((e) => e.path === "days/2026-02-30")).toBe(true);
    expect(q.parity.find((c) => c.name === "plan: old items = plan items + quarantined items")).toMatchObject({ legacy: 9, imported: 9, matches: true });
  });

  it("weights and stock are compared as counts and sums", () => {
    expect(named("weigh-ins: days with a weight")).toMatchObject({ legacy: 4, imported: 3, matches: false });
    expect(named("weigh-ins: sum of kg")).toMatchObject({ legacy: 321.5, imported: 241.4 });
    expect(named("pantry: total amount (g + ml)")).toMatchObject({ legacy: 850, imported: 750 });
    const manual = plan(legacyBackup(), { unknownWeightSource: "manual" }).parity;
    expect(manual.find((c) => c.name === "weigh-ins: sum of kg")?.matches).toBe(true);
  });

  it("the energy of each day is computed twice, the old way and with the domain on the records (hand-checked values)", () => {
    // 2026-10-01: bowl (200·3.5 + 300·1.1 + 10·8.84)/2 = 559.2, rice 100·3.5 = 350, quick 800 (now a free treat) → old 1709.2, new 1709.2.
    // 2026-10-02: old snack 50·5 = 250, pasta (unknown) + oil 8·8.84 = 70.72 → old 320.72, new 250.
    // 2026-10-03: eaten snapshot (150·3.5 + 300·1.1)/2·2 = 855 vs current bowl 1118.4; eggs 120·1.4 = 168.
    expect(p.dayParity).toEqual([
      { day: "2026-10-02", legacyKcal: 320.72, importedKcal: 250, quarantinedEntries: 1 },
      { day: "2026-10-03", legacyKcal: 1023, importedKcal: 1286.4, quarantinedEntries: 1 },
    ]);
  });

  it("a clean plan matches exactly", () => {
    const clean = {
      app: "Engine",
      version: 3,
      exported: "2026-10-05T08:00:00.000Z",
      foods: { a: { id: "a", name: "A", unit: "g", per: { kcal: 123, p: 10, c: 10, f: 5 }, source: "custom" } },
      recipes: { r: { id: "r", name: "R", servings: 3, ingredients: [{ food: "a", g: 90 }] } },
      days: { "2026-10-01": { meals: { lunch: [{ id: "i1", kind: "food", ref: "a", qty: 150, eaten: true }, { id: "i2", kind: "recipe", ref: "r", qty: 2 }] } } },
    };
    const c = plan(clean);
    expect(c.parity.every((x) => x.matches)).toBe(true);
    expect(c.dayParity).toEqual([]);
    expect(c.parity.find((x) => x.name === "plan: energy of every planned day (kcal)")).toMatchObject({ legacy: 258.3, imported: 258.3 });
  });
});

// ---------------------------------------------------------------- hostile input

/** Replaces the value at a random path of the backup with a hostile one. */
function mutate(backup: unknown, path: readonly number[], value: unknown): unknown {
  if (path.length === 0 || typeof backup !== "object" || backup === null) return value;
  const keys = Object.keys(backup);
  if (keys.length === 0) return value;
  const key = keys[(path[0] ?? 0) % keys.length] as string;
  const copy: Record<string, unknown> = Array.isArray(backup) ? ([...backup] as unknown as Record<string, unknown>) : { ...(backup as Record<string, unknown>) };
  copy[key] = mutate((backup as Record<string, unknown>)[key], path.slice(1), value);
  return copy;
}

const hostile = fc.oneof(
  fc.anything(),
  fc.constantFrom(null, undefined, "", "NaN", "1e400", 1e308, -1e308, Number.MAX_VALUE, -0, Infinity, NaN, [], {}, "__proto__", "x".repeat(5000)),
  fc.constant(JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}}') as unknown),
  fc.integer(),
  fc.double(),
);

function assertSound(p: ReturnType<typeof planLegacyImport>): void {
  expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  if (!p.ok) return;
  const keys = new Set<string>();
  for (const r of p.value.records) {
    const checked = validateRecord({ collection: r.collection, id: r.id, data: r.data, hlc: stamp(1), deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS);
    expect(checked.ok, checked.ok ? "" : checked.error).toBe(true);
    keys.add(`${r.collection}/${r.id}`);
  }
  expect(keys.size).toBe(p.value.records.length);
  expect(JSON.stringify(p.value)).not.toContain(FAKE_KEY);
}

describe("planLegacyImport: hostile input (property tests)", () => {
  it("never throws on anything at all", () => {
    fc.assert(fc.property(fc.anything(), (x) => assertSound(planLegacyImport(x))), { numRuns: 300 });
  });

  it("a backup with any field replaced by a hostile value still gives only valid records, deterministically", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 7 }), hostile, (path, value) => {
        const input = mutate(legacyBackup(), path, value);
        const first = planLegacyImport(input);
        assertSound(first);
        expect(planLegacyImport(input)).toEqual(first);
      }),
      { numRuns: 500 },
    );
    // 500 plans, each planned twice: about 3 s alone, more on a busy machine, so the default 5 s limit is too tight.
  }, 60_000);

  it("parts of the wrong type, missing fields and __proto__ keys are quarantined or skipped, never thrown", () => {
    const parts = ["foods", "recipes", "days", "logm", "train", "body", "shop", "settings", "photos"];
    fc.assert(
      fc.property(fc.constantFrom(...parts), hostile, (part, value) => {
        const input = { ...legacyBackup(), [part]: value };
        assertSound(planLegacyImport(input));
      }),
      { numRuns: 300 },
    );
    const proto = JSON.parse('{"app":"Engine","version":3,"foods":{"__proto__":{"id":"x","name":"X","per":{"kcal":1,"p":0,"c":0,"f":0},"source":"custom"}},"days":{"__proto__":{}}}') as unknown;
    const p = planLegacyImport(proto);
    assertSound(p);
    expect(p.ok && p.value.records).toEqual([]);
    expect(p.ok && p.value.quarantine.map((q) => q.path)).toEqual(["foods/__proto__", "days/__proto__"]);
  });

  it("enormous numbers never become records the domain would refuse", () => {
    fc.assert(
      fc.property(fc.oneof(fc.double(), fc.constantFrom(1e308, 1e21, Number.MAX_SAFE_INTEGER + 2)), (n) => {
        const backup = legacyBackup();
        const days = backup["days"] as Record<string, { meals: Record<string, { qty: unknown }[]> }>;
        const item = days["2026-10-01"]?.meals["dinner"]?.[0];
        if (item !== undefined) item.qty = n;
        (backup["shop"] as { pantry: Record<string, { g: unknown }> }).pantry["t-rice"] = { g: n };
        assertSound(planLegacyImport(backup));
      }),
      { numRuns: 300 },
    );
  });
});

describe("planLegacyImport: daily wellness", () => {
  const p = plan();
  const day = "logm/2026-10/2026-10-04#wellness";
  const record = byPath(p, "daily_wellness", day);

  it("one record per day with the readings and the journal, all taken as typed by the user, with the HRV measure unspecified", () => {
    expect(record?.id).toBe(legacyRecordId("daily_wellness", day));
    const read = dailyWellnessFromData(data(record));
    expect(read.ok && read.value).toEqual({
      id: record?.id,
      day: "2026-10-04",
      restingHeartRate: { value: 50, source: "user", provenance: "user" },
      hrv: { value: 61, source: "user", provenance: "user", method: "unspecified" },
      sleepMinutes: { value: 432, source: "user", provenance: "user" },
      waterMl: { value: 1500, source: "user", provenance: "user" },
      mood: { value: 4, source: "user", provenance: "user" },
      energy: { value: 3, source: "user", provenance: "user" },
      stress: { value: 2, source: "user", provenance: "user" },
      note: "slow start",
    });
  });

  it("a day with only zeros or empty values is not a record (null is not 0)", () => {
    expect(p.records.filter((r) => r.collection === "daily_wellness").map((r) => r.legacyPath)).toEqual([day]);
  });

  it("an invalid journal value is not shown by the old Engine and is not imported; soreness by a verified zone is imported and the training feel waits in quarantine", () => {
    expect(byPath(p, "daily_wellness", day)).toBeDefined();
    expect(JSON.stringify(record?.data)).not.toContain("productivity");
    // The zone `quads` has a verified match: it is a soreness record of the day (with the app's id for that day), not a quarantine row.
    expect(p.records.find((r) => r.collection === "soreness_days")?.data).toMatchObject({ day: "2026-10-04", groups: { quadriceps: 2 } });
    expect(p.quarantine.some((q) => q.path.endsWith("jr.d"))).toBe(false);
    expect(reasonOf(p, `${day}.jr.f`)).toContain("training feel");
    expect(p.unmapped.filter((u) => u.part === "logm.jr")).toEqual([]);
  });

  it("the sleep estimate and the battery stay discarded, and the parity of the readings holds", () => {
    expect(p.discarded.map((d) => d.path)).toContain("settings.sleep");
    const wanted = p.parity.filter((c) => c.name.startsWith("wellness:"));
    expect(wanted).toHaveLength(3);
    for (const c of wanted) expect(c.matches, c.name).toBe(true);
    expect(wanted[1]).toMatchObject({ legacy: 1500, imported: 1500 });
  });

  it("a value that Sinew refuses goes to quarantine on its own and the rest of the day is imported", () => {
    const backup = legacyBackup() as { logm: Record<string, { days: Record<string, Record<string, unknown>> }> };
    const target = backup.logm["2026-10"]?.days["2026-10-04"];
    if (target === undefined) throw new Error("fixture");
    target["rhr"] = 999;
    target["jr"] = { n: "x".repeat(141) };
    const q = plan(backup);
    expect(reasonOf(q, "logm/2026-10/2026-10-04#wellness.rhr")).toContain("restingHeartRate");
    expect(reasonOf(q, "logm/2026-10/2026-10-04#wellness.jr.n")).toContain("140");
    const read = dailyWellnessFromData(data(byPath(q, "daily_wellness", day)));
    expect(read.ok && read.value.restingHeartRate).toBeUndefined();
    expect(read.ok && read.value.hrv?.value).toBe(61);
    for (const c of q.parity.filter((x) => x.name.startsWith("wellness:"))) expect(c.matches || c.name.includes("resting"), c.name).toBe(true);
  });

  it("importing twice gives the same ids", () => {
    const again = plan();
    expect(again.records.filter((r) => r.collection === "daily_wellness").map((r) => r.id)).toEqual(p.records.filter((r) => r.collection === "daily_wellness").map((r) => r.id));
  });
});

describe("long legacy keys never collide (audit suspect 5: confirmed)", () => {
  /** The first object in the backup that holds a `planned` list (a day of the training log). */
  const dayWithPlanned = (node: unknown): Record<string, unknown> | undefined => {
    const pending: unknown[] = [node];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (next === null || typeof next !== "object") continue;
      if (!Array.isArray(next) && Array.isArray((next as Record<string, unknown>)["planned"])) return next as Record<string, unknown>;
      pending.push(...Object.values(next));
    }
    return undefined;
  };

  it("pathKey keeps a key that fits and bounds a longer one without collisions", () => {
    expect(pathKey("t-rice", 80)).toBe("t-rice");
    expect(pathKey("x".repeat(80), 80)).toBe("x".repeat(80));
    const a = pathKey(`${"x".repeat(90)}A`, 80);
    const b = pathKey(`${"x".repeat(90)}B`, 80);
    expect(a).toHaveLength(80);
    expect(a).not.toBe(b);
    expect(pathKey(`${"x".repeat(90)}A`, 80)).toBe(a); // deterministic: the same key, the same path, on every import
  });

  it("two unknown body keys sharing their first 80 characters keep two quarantine paths", () => {
    const backup = legacyBackup();
    const prefix = "x".repeat(85);
    (backup["body"] as Record<string, unknown>)[`${prefix}A`] = { kept: "A" };
    (backup["body"] as Record<string, unknown>)[`${prefix}B`] = { kept: "B" };
    const paths = plan(backup).quarantine.filter((q) => q.path.startsWith(`body/${prefix.slice(0, 10)}`)).map((q) => q.path);
    expect(paths).toHaveLength(2);
    expect(new Set(paths).size).toBe(2);
  });

  it("two planned sessions whose ids share their first 300 characters stay two sessions", () => {
    const backup = legacyBackup();
    const day = dayWithPlanned(backup);
    if (day === undefined) throw new Error("the fixture has a day with planned sessions");
    const id = "s".repeat(320);
    day["planned"] = [{ id: `${id}1`, sport: "Run", note: "Long A", min: 30 }, { id: `${id}2`, sport: "Run", note: "Long B", min: 40 }];
    const titles = plan(backup)
      .records.filter((r) => r.collection === "planned_workouts")
      .map((r) => (r.data as { title?: unknown }).title)
      .filter((t) => t === "Long A" || t === "Long B");
    expect(titles.sort()).toEqual(["Long A", "Long B"]);
  });
});

describe("planLegacyImport: athlete profile", () => {
  const withProfile = (profile: unknown): Record<string, unknown> => {
    const raw = legacyBackup();
    const settings = raw["settings"] as Record<string, unknown>;
    return { ...raw, settings: { ...settings, fit: { ...(settings["fit"] as object), profile } } };
  };
  const profileOf = (p: LegacyImportPlan): LegacyRecord | undefined => byPath(p, "profile", "settings/fit/profile");

  it("sex and height of the synthetic file become the one profile, declared, under its fixed id", () => {
    const r = profileOf(plan());
    expect(r?.id).toBe(ATHLETE_PROFILE_ID);
    expect(data(r)).toEqual({ id: ATHLETE_PROFILE_ID, sex: "male", heightCm: 180, heightProvenance: "declared" });
    expect(profileFromData(data(r)).ok).toBe(true);
  });

  it("a birth date comes too; the other profile fields stay in the settings quarantine, the read ones do not", () => {
    const p = plan(withProfile({ name: "N", sex: "Female", dob: "1994-03-02", height: "165,5", startWeight: 60, bf: null, maxHr: 190 }));
    expect(data(profileOf(p))).toEqual({ id: ATHLETE_PROFILE_ID, sex: "female", birthDate: "1994-03-02", heightCm: 165.5, heightProvenance: "declared" });
    const settings = p.quarantine.find((q) => q.path === "settings#energy")?.payload as { fit: { profile: Record<string, unknown> } };
    expect(settings.fit.profile).toEqual({ name: "N", startWeight: 60, bf: null, maxHr: 190 });
  });

  it("the old Engine's untouched default profile is not a declaration: skipped, no record", () => {
    const p = plan(withProfile({ name: "", surname: "", sex: "Male", dob: "", height: 175, startWeight: 75, bf: null, maxHr: null }));
    expect(profileOf(p)).toBeUndefined();
    expect(p.skipped.find((s) => s.path === "settings/fit/profile")?.reason).toContain("default");
    expect(p.counts["profile"] ?? 0).toBe(0);
  });

  it("an unreadable field goes to the quarantine alone; blank fields are unknown, not 0", () => {
    const p = plan(withProfile({ sex: "X", dob: "1994-02-30", height: 0 }));
    expect(profileOf(p)).toBeUndefined();
    expect(reasonOf(p, "settings/fit/profile#sex")).toBe("not Male or Female");
    expect(reasonOf(p, "settings/fit/profile#dob")).toContain("calendar day");
    expect(reasonOf(p, "settings/fit/profile#height")).toBeUndefined();
    const q = plan(withProfile({ sex: "Female", height: 1.65 }));
    expect(data(profileOf(q))).toEqual({ id: ATHLETE_PROFILE_ID, sex: "female" });
    expect(reasonOf(q, "settings/fit/profile#height")).toContain("cm");
  });

  it("parity: every typed field is imported or quarantined", () => {
    const check = (p: LegacyImportPlan) => p.parity.find((c) => c.name === "profile: fields typed in the old Engine = imported + quarantined");
    expect(check(plan())).toMatchObject({ legacy: 2, imported: 2, matches: true });
    expect(check(plan(withProfile({ sex: "X", dob: "1994-03-02", height: 1.65 })))).toMatchObject({ legacy: 3, imported: 3, matches: true });
    expect(check(plan(withProfile({ sex: "Male", dob: "", height: 175 })))).toMatchObject({ legacy: 0, imported: 0, matches: true });
  });
});
