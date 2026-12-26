import { putRecord, removeRecord, weighInToData } from "@sinew/data";
import { createWeighIn, type IsoDate } from "@sinew/domain";
import type { AppRuntime } from "../../data/types";
import { WEIGH_INS } from "../checkin/records";
import { CHECKIN_SKIPS, readSkips, skipToData } from "../checkin/skips";

/** What one «Annulla» puts back: the weigh-in just written, and the «I record nothing today» it took away. */
export interface SavedWeighIn {
  readonly id: string;
  readonly skip: string | null;
}

/** Writes today's weigh-in like the Check-in does; `null` when it could not be written (the data stays as it was). A chunk of its own: only a tap loads it. */
export async function saveWeighIn(runtime: AppRuntime, today: IsoDate, weightKg: number): Promise<SavedWeighIn | null> {
  const ctx = runtime.data.ctx;
  const id = ctx.newId();
  const made = createWeighIn({ id, day: today, weightKg, source: "manual" });
  const written = made.ok ? await putRecord(ctx, { collection: WEIGH_INS, id }, weighInToData(made.value)) : null;
  if (written === null || !written.ok) return null;
  // A day with something recorded is no longer a skipped day.
  const skip = readSkips(await ctx.store.list(CHECKIN_SKIPS)).skips.get(today)?.id ?? null;
  if (skip !== null) await removeRecord(ctx, { collection: CHECKIN_SKIPS, id: skip });
  return { id, skip };
}

/** Takes it back, and puts the «I record nothing today» back if it was there; `false` when the weigh-in could not be removed. */
export async function undoWeighIn(runtime: AppRuntime, today: IsoDate, last: SavedWeighIn): Promise<boolean> {
  const ctx = runtime.data.ctx;
  const removed = await removeRecord(ctx, { collection: WEIGH_INS, id: last.id });
  if (!removed.ok) return false;
  if (last.skip !== null) await putRecord(ctx, { collection: CHECKIN_SKIPS, id: last.skip }, skipToData(today));
  return true;
}
