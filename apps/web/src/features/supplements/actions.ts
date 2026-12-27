import {
  checkRecord, ensureSchemas,
  MEAL_TIMES_COLLECTION,
  MEAL_TIMES_ID,
  mealTimesToData,
  nameUuid,
  putRecord,
  removeRecord,
  supplementFromData,
  supplementIntakeFromData,
  supplementIntakeToData,
  supplementToData,
  type DataContext,
  type Json,
  type StoredRecord,
} from "@sinew/data";
import { countStock, err, ok, takenAtFor, type IsoDate, type MealTimes, type Moment, type Result, type Supplement, type SupplementIntake } from "@sinew/domain";
import { SUPPLEMENT_INTAKES, SUPPLEMENTS } from "./useSupplements";

/** Namespace of the ids derived by this screen. Fixed forever: changing it would change every id. */
export const SUPPLEMENTS_NAMESPACE = "b3a1f6d2-7c48-4e19-8a35-5d0e9c2f1b76";

/** The id of the tick of a dose: one per supplement, day and slot, so ticking twice (on one device or two) is the same record. */
export const intakeIdFor = (supplementId: string, day: IsoDate, slot: string): string => nameUuid(SUPPLEMENTS_NAMESPACE, `intake:${supplementId}:${day}:${slot}`);

/** A dose of a day: which supplement and which of its time tokens. The records are read again when it is written, never taken from a screen's copy. */
export interface Target {
  readonly supplementId: string;
  readonly slot: string;
}

interface Item {
  readonly collection: string;
  readonly id: string;
  /** `null` writes a tombstone: the row is gone, other devices learn of it. */
  readonly data: Json | null;
}

/** Several records in one atomic write, through the same gate as a single one (schema check, clock stamp). */
async function writeAll(ctx: DataContext, items: readonly Item[]): Promise<Result<true, string>> {
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  for (const item of items) {
    if (item.data === null) {
      records.push({ collection: item.collection, id: item.id, data: null, hlc: ctx.clock.tick(), deleted: true });
      continue;
    }
    const checked = checkRecord(ctx, { collection: item.collection, id: item.id, data: item.data, hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`${item.collection}/${item.id}: ${checked.error}`);
    records.push(checked.value);
  }
  await ctx.store.write(records);
  return ok(true);
}

async function intakesOn(ctx: DataContext, day: IsoDate): Promise<readonly SupplementIntake[]> {
  const rows = await ctx.store.list(SUPPLEMENT_INTAKES);
  return rows.flatMap((row) => {
    const read = supplementIntakeFromData(row.data);
    return read.ok && read.value.day === day ? [read.value] : [];
  });
}

/**
 * A supplement whose stock was written by an older version (a number with no count day, already net of every tick until now) gets its count day
 * the first time a dose is ticked: the stock is stated as of the START of `day`, so what is ticked from then on comes off by itself (SNW-1173).
 * One write per such supplement; nothing for one that is not counted or already has its day.
 */
async function legacyStockItems(ctx: DataContext, ids: ReadonlySet<string>, day: IsoDate): Promise<readonly Item[]> {
  const items: Item[] = [];
  if (ids.size === 0) return items;
  const ticks = (await ctx.store.list(SUPPLEMENT_INTAKES)).flatMap((r) => {
    const i = supplementIntakeFromData(r.data);
    return i.ok ? [i.value] : [];
  });
  for (const id of ids) {
    const row = await ctx.store.get({ collection: SUPPLEMENTS, id });
    if (row === undefined || row.deleted) continue;
    const read = supplementFromData(row.data);
    if (!read.ok || read.value.stock === undefined || read.value.stockCountedOn !== undefined) continue;
    items.push({ collection: SUPPLEMENTS, id, data: supplementToData({ ...read.value, ...countStock(read.value.stock, day, ticks.filter((i) => i.supplementId === id)) }) });
  }
  return items;
}

/**
 * Tick doses as taken: one intake record each (the clock time for today, `late` for a day that is over), in one write. A dose that already has a
 * tick is left alone, so a double tap or two devices never count twice. The stock is NOT written: it is worked out from the ticks (`stockLeft`).
 */
export async function takeDoses(ctx: DataContext, targets: readonly Target[], day: IsoDate, now: Moment): Promise<Result<true, string>> {
  const existing = await intakesOn(ctx, day);
  const todo = targets.filter((t) => !existing.some((i) => i.supplementId === t.supplementId && i.slot === t.slot));
  const takenAt = takenAtFor(day, now);
  const intakes: Item[] = todo.map((t) => {
    const id = intakeIdFor(t.supplementId, day, t.slot);
    return { collection: SUPPLEMENT_INTAKES, id, data: supplementIntakeToData({ id, supplementId: t.supplementId, day, slot: t.slot, takenAt }) };
  });
  return writeAll(ctx, [...intakes, ...(await legacyStockItems(ctx, new Set(todo.map((t) => t.supplementId)), day))]);
}

/** Take ticks back: the intake records go (tombstones) and the doses are back in the stock by themselves. A dose with no tick is left alone. */
export async function untakeDoses(ctx: DataContext, targets: readonly Target[], day: IsoDate): Promise<Result<true, string>> {
  const existing = await intakesOn(ctx, day);
  const done = targets.flatMap((t) => existing.filter((i) => i.supplementId === t.supplementId && i.slot === t.slot));
  return writeAll(ctx, done.map((i) => ({ collection: SUPPLEMENT_INTAKES, id: i.id, data: null })));
}

export async function saveSupplement(ctx: DataContext, supplement: Supplement): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: SUPPLEMENTS, id: supplement.id }, supplementToData(supplement));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Delete a supplement (a tombstone). The ticks of the past stay: they are what was taken. */
export async function removeSupplement(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: SUPPLEMENTS, id });
  return removed.ok ? ok(true) : err(removed.error.code);
}

/** Writes the person's usual times of the day: the one record every screen reads (supplements, reminders, the meal of the hour). */
export async function saveMealTimes(ctx: DataContext, times: MealTimes): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: MEAL_TIMES_COLLECTION, id: MEAL_TIMES_ID }, mealTimesToData(times));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Back to the defaults: the record goes (a tombstone, other devices learn of it). */
export async function resetMealTimes(ctx: DataContext): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: MEAL_TIMES_COLLECTION, id: MEAL_TIMES_ID });
  return removed.ok ? ok(true) : err(removed.error.code);
}
