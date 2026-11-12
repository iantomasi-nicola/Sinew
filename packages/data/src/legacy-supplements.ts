import { createSupplement, createSupplementIntake, isIsoDate, isSupplementTime, type IsoDate } from "@sinew/domain";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { entriesOf, field, isLegacyId, isObj, listOf, numberOf, textOf, type Obj } from "./legacy-read";
import { pathKey } from "./legacy-ids";
import { supplementIntakeToData, supplementToData } from "./supplement-records";

/**
 * Supplements of the old Engine. FORMAT VERIFIED on the Engine source (read only, 12/11/2026: `SUPPS`, `suppSlots`, `supp-save`,
 * `supp-tick`, `suppMark`):
 *  - the definitions are `settings.supps`, a list of `{ id: "sp<base36>", name, dose: free text, times: ["HH:MM" | "~b" | "~b+" | "~l"
 *    | "~l+" | "~d" | "~d+" | "~bed"], days: [] (every day) or weekdays 0 = Monday ... 6 = Sunday, stock: whole number | null, withFood,
 *    on: false when paused, since: "YYYY-MM-DD" }`. Engine ignores an entry without a name (so does this reader). A missing or empty
 *    `times` means a single dose at 08:00 (`suppSlots`).
 *  - the ticks are in the daily log: `logm[month].days[day].supp = { "<id>@<time>": "HH:MM" | "late" }`, where `<time>` is the time
 *    token of the definition the tick belongs to and the value is when it was ticked (`late`: a past day ticked afterwards).
 * Sinew keeps the same two things as two collections (`supplements`, `supplement_intakes`); the time tokens are kept as they are,
 * because a token tied to a meal («after lunch») follows the person's meal times, which are not a Sinew setting yet (SNW-941).
 * The stock Engine counted down on each tick is imported as it was in the file; Sinew does not count it down yet.
 */

/** The legacy ids of the supplements that were imported, as the ticks refer to them (`legacy id -> record id`). */
export type SupplementIndex = ReadonlyMap<string, string>;

const stockOf = (value: unknown): number | null | "invalid" => {
  if (value === undefined || value === null || value === "") return null;
  const n = numberOf(typeof value === "string" ? Number(value) : value);
  return n === null || n < 0 ? "invalid" : Math.round(n);
};

/** Reads `settings.supps` into `supplements` records. Returns the index the ticks need. A row that cannot be read goes to quarantine whole. */
export function importSupplements(b: LegacyPlanBuilder, settings: unknown): SupplementIndex {
  const index = new Map<string, string>();
  if (!isObj(settings)) return index;
  const raw = field(settings, "supps");
  if (raw === undefined || raw === null) return index;
  if (!Array.isArray(raw)) {
    b.quarantined("settings/supps", "supplements: not a list", raw);
    return index;
  }
  raw.forEach((entry, i) => {
    const path = `settings/supps/${i}`;
    if (!isObj(entry)) {
      b.quarantined(path, "supplement entry that is not an object", entry);
      return;
    }
    const name = (textOf(field(entry, "name")) ?? "").trim();
    if (name === "") {
      b.skip(path, "supplement without a name: the old Engine did not show it either");
      return;
    }
    const legacyId = field(entry, "id");
    if (!isLegacyId(legacyId)) {
      b.quarantined(path, "supplement without a usable id: its ticks could not be linked", entry);
      return;
    }
    if (index.has(legacyId)) {
      b.quarantined(path, "supplement with the same id as an earlier one", entry);
      return;
    }
    const stock = stockOf(field(entry, "stock"));
    if (stock === "invalid") {
      b.quarantined(path, "supplement with a stock that is not a number of doses (0 or more)", entry);
      return;
    }
    const times = listOf(field(entry, "times"));
    const sinceText = textOf(field(entry, "since"));
    const dose = textOf(field(entry, "dose"));
    const made = createSupplement({
      id: b.idFor("supplements", `supplements/${legacyId}`),
      name,
      times: times.length === 0 ? ["08:00"] : (times as readonly string[]),
      days: listOf(field(entry, "days")) as readonly number[],
      ...(dose === null ? {} : { dose }),
      ...(stock === null ? {} : { stock }),
      withFood: field(entry, "withFood") === true,
      active: field(entry, "on") !== false,
      ...(sinceText !== null && isIsoDate(sinceText) ? { since: sinceText } : {}),
    });
    if (sinceText !== null && sinceText !== "" && !isIsoDate(sinceText)) {
      b.quarantined(path, "supplement with a start day that is not a calendar date", entry);
      return;
    }
    if (!made.ok) {
      b.quarantined(path, `supplement: ${made.error}`, entry);
      return;
    }
    if (b.add("supplements", `supplements/${legacyId}`, supplementToData(made.value), entry)) index.set(legacyId, made.value.id);
  });
  return index;
}

/** Reads the ticks of one log day (`supp`) into `supplement_intakes` records. A tick that cannot be linked or read goes to quarantine. */
export function importSupplementTicks(b: LegacyPlanBuilder, path: string, day: IsoDate, raw: Obj, supplements: SupplementIndex): void {
  const ticks = field(raw, "supp");
  if (ticks === undefined || ticks === null) return;
  if (!isObj(ticks)) {
    b.quarantined(`${path}#supp`, "supplement ticks of the day: not an object", ticks);
    return;
  }
  for (const [key, value] of entriesOf(ticks)) {
    const tickPath = `${path}/supp/${pathKey(key, 120)}`;
    const at = key.indexOf("@");
    const legacyId = at < 0 ? "" : key.slice(0, at);
    const slot = at < 0 ? "" : key.slice(at + 1);
    const supplementId = supplements.get(legacyId);
    if (!isSupplementTime(slot) || legacyId === "") {
      b.quarantined(tickPath, "supplement tick whose key is not «id@time»", { [key]: value });
    } else if (supplementId === undefined) {
      b.quarantined(tickPath, "supplement tick of a supplement that is not in the list (deleted or not readable in the old Engine)", { [key]: value });
    } else {
      const takenAt = textOf(value);
      const made = createSupplementIntake({
        id: b.idFor("supplement_intakes", `supplement_intakes/${day}/${pathKey(key, 120)}`),
        supplementId,
        day,
        slot,
        takenAt: takenAt ?? "",
      });
      if (!made.ok) b.quarantined(tickPath, `supplement tick: ${made.error}`, { [key]: value });
      else b.add("supplement_intakes", `supplement_intakes/${day}/${pathKey(key, 120)}`, supplementIntakeToData(made.value), { [key]: value });
    }
  }
}
