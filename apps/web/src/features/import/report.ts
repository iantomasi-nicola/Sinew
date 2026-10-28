import { LEGACY_TARGET_COLLECTIONS, type LegacyApplySummary, type LegacyImportPlan, type LegacyTargetCollection } from "@sinew/data";
import { z } from "zod";

/*
  The report the user can copy or download and send back. It holds COUNTS AND CODES ONLY: the importer's own texts
  and paths carry names, ids, dates and values from the backup, so they never go in. A text that no rule below
  recognises becomes «other» instead of passing through.
*/

/** Known first segments of a legacy path; anything else (a user key, a part of a future version) is «other». */
export const AREAS = ["foods", "recipes", "days", "logm", "body", "train", "shop", "settings", "photos", "other"] as const;
export type Area = (typeof AREAS)[number];

export function areaOf(path: string): Area {
  const first = path.split(/[/.#]/, 1)[0] ?? "";
  return (AREAS as readonly string[]).includes(first) ? (first as Area) : "other";
}

/** The first rule that matches wins. The texts are the importer's English one-liners; only the codes leave this file. */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/not a whole number of portions/, "portions-not-whole"],
  [/quick add/, "quick-add"],
  [/api keys/, "api-keys"],
  [/removed by decision/, "decision"],
  [/estimated weight/, "weight-estimated"],
  [/taken as typed by hand/, "weight-assumed"],
  [/without a known origin|without weightsrc/, "weight-origin"],
  [/superseded by|same weight as/, "weight-superseded"],
  [/progress photo|photo image|photos are migrated/, "photos"],
  [/in the old engine's bin/, "bin"],
  [/nothing in stock|negative stock/, "stock"],
  [/rest day marker/, "rest-day"],
  [/state of the old/, "interface-state"],
  [/snapshot|changed after this meal/, "recipe-snapshot"],
  [/recording of the old live player/, "live-player"],
  [/intervals\.icu/, "intervals-icu"],
  [/not better than the best/, "not-a-record"],
  [/no sinew collection yet|without a sinew collection/, "no-collection"],
  [/no sinew field|has no field for it yet|are not summed/, "no-field"],
  [/not a valid old engine id/, "bad-key"],
  [/not a calendar day|no valid day|no valid date|no start day|no export date/, "bad-date"],
  [/not an object|not a list|not a set of/, "bad-shape"],
  [/price/, "price"],
  [/ingredient/, "ingredient"],
  [/quantity|not greater than 0/, "quantity"],
  [/part .* does not know|a part this importer/, "unknown-part"],
  [/^(foods|recipes|plan_items|meal_log|stock_movements|weigh_ins|goals|planned_workouts|food_prices|shopping_extras|body_measurements|activities|personal_records|record_dismissals|daily_wellness): |^(plan item|meal log|activity|goal|record|extra|weigh-in|planned workout|body measurement|daily wellness|refused suggestion|food|recipe)\b.*:/, "invalid-value"],
  [/no sport|no duration|without a (sport|duration)|session/, "session-incomplete"],
  [/no target|no start value/, "goal-incomplete"],
];

/** Every code the rules can give, plus «other»: the screen and the tests need a label for each. */
export const REASON_CODES: readonly string[] = [...new Set([...RULES.map(([, code]) => code), "other"])];

export function reasonCode(text: string): string {
  const lower = text.toLowerCase();
  for (const [pattern, code] of RULES) if (pattern.test(lower)) return code;
  return "other";
}

export const CODE_GROUP = z.object({ area: z.enum(AREAS), code: z.string().regex(/^[a-z-]{1,40}$/), count: z.number().int().nonnegative() });
const GroupsSchema = z.object({ total: z.number().int().nonnegative(), groups: z.array(CODE_GROUP) });

export const ReportSchema = z.object({
  kind: z.literal("sinew-legacy-import-report"),
  version: z.literal(1),
  generatedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.object({ app: z.string().regex(/^[A-Za-z]{1,12}$/).nullable(), version: z.number().int().nullable() }),
  counts: z.record(z.string(), z.number().int().nonnegative()),
  quarantine: GroupsSchema,
  discarded: GroupsSchema,
  skipped: GroupsSchema,
  warnings: GroupsSchema,
  unmappedFields: z.number().int().nonnegative(),
  parity: z.array(z.object({ code: z.string().regex(/^[a-z-]{1,80}$/), matches: z.boolean(), legacy: z.number().optional(), imported: z.number().optional() })),
  dayParity: z.object({ days: z.number().int().nonnegative(), quarantinedEntries: z.number().int().nonnegative() }),
  apply: z
    .object({ created: z.number().int(), updated: z.number().int(), unchanged: z.number().int(), keptSinew: z.number().int(), conflicts: z.number().int(), quarantined: z.number().int(), orphans: z.number().int() })
    .nullable(),
});
export type ImportReport = z.infer<typeof ReportSchema>;
export type CodeGroup = z.infer<typeof CODE_GROUP>;

/** Rows of the plan counted by (area, code), sorted so the same plan gives the same text. */
export function groupRows(rows: readonly { readonly path: string; readonly text: string }[]): { total: number; groups: CodeGroup[] } {
  const counts = new Map<string, CodeGroup>();
  for (const row of rows) {
    const area = areaOf(row.path);
    const code = reasonCode(row.text);
    const key = `${area}\u0000${code}`;
    const group = counts.get(key) ?? { area, code, count: 0 };
    counts.set(key, { ...group, count: group.count + 1 });
  }
  const groups = [...counts.values()].sort((a, b) => (a.area === b.area ? (a.code < b.code ? -1 : 1) : a.area < b.area ? -1 : 1));
  return { total: rows.length, groups };
}

/** Checks whose numbers are sums of weights, lengths, minutes or energy: only the verdict leaves the device. */
const isSum = (name: string): boolean => /sum of|total|energy of/.test(name);

export const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

export function buildReport(plan: LegacyImportPlan, applied: LegacyApplySummary | null, now: Date): ImportReport {
  const counts = Object.fromEntries(LEGACY_TARGET_COLLECTIONS.map((c: LegacyTargetCollection) => [c, plan.counts[c]]));
  return {
    kind: "sinew-legacy-import-report",
    version: 1,
    generatedOn: now.toISOString().slice(0, 10),
    source: { app: plan.source.app, version: plan.source.version },
    counts,
    quarantine: groupRows(plan.quarantine.map((q) => ({ path: q.path, text: q.reason }))),
    discarded: groupRows(plan.discarded.map((d) => ({ path: d.path, text: d.reason }))),
    skipped: groupRows(plan.skipped.map((d) => ({ path: d.path, text: d.reason }))),
    warnings: groupRows(plan.warnings.map((w) => ({ path: w.path, text: w.message }))),
    unmappedFields: plan.unmapped.reduce((total, u) => total + u.count, 0),
    parity: plan.parity.map((p) => (isSum(p.name) ? { code: slug(p.name), matches: p.matches } : { code: slug(p.name), matches: p.matches, legacy: p.legacy, imported: p.imported })),
    dayParity: { days: plan.dayParity.length, quarantinedEntries: plan.dayParity.reduce((total, d) => total + d.quarantinedEntries, 0) },
    apply:
      applied === null
        ? null
        : {
            created: applied.created,
            updated: applied.updated,
            unchanged: applied.unchanged,
            keptSinew: applied.keptSinew,
            conflicts: applied.conflicts.length,
            quarantined: applied.quarantined,
            orphans: applied.orphans.length,
          },
  };
}

export const reportText = (report: ImportReport): string => `${JSON.stringify(report, null, 2)}\n`;
