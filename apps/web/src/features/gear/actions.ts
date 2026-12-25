import { gearToData, gearUseToData, nameUuid, putRecord, putRecords, removeRecord, type DataContext } from "@sinew/data";
import { createGear, createGearUse, err, ok, type Gear, type GearInput, type GearUse, type Result } from "@sinew/domain";
import { GEAR, GEAR_USES } from "./data";

/** Namespace of the ids derived here. Fixed forever: changing it would change every id. */
export const GEAR_NAMESPACE = "9b3e6c1a-52d8-4f07-8a41-d7c05e19b6f2";

/** One link per pair, whatever the device: linking the same session to the same gear twice is the same record. */
export const pairId = (activityId: string, gearId: string): string => nameUuid(GEAR_NAMESPACE, `use:${activityId}:${gearId}`);

const reason = (error: { readonly code: string; readonly reason?: string }): string => (error.code === "invalid-record" && error.reason !== undefined ? error.reason : error.code);

export async function saveGear(ctx: DataContext, input: GearInput): Promise<Result<Gear, string>> {
  const made = createGear(input);
  if (!made.ok) return err(made.error);
  const written = await putRecord(ctx, { collection: GEAR, id: made.value.id }, gearToData(made.value));
  return written.ok ? ok(made.value) : err(reason(written.error));
}

/** Removes the gear and every link to it (the sessions are untouched). */
export async function deleteGear(ctx: DataContext, id: string, uses: readonly GearUse[]): Promise<Result<true, string>> {
  for (const u of uses.filter((x) => x.gearId === id)) {
    const gone = await removeRecord(ctx, { collection: GEAR_USES, id: u.id });
    if (!gone.ok) return err(reason(gone.error));
  }
  const gone = await removeRecord(ctx, { collection: GEAR, id });
  return gone.ok ? ok(true) : err(reason(gone.error));
}

export async function linkUses(ctx: DataContext, pairs: readonly Readonly<{ activityId: string; gearId: string }>[]): Promise<Result<true, string>> {
  const drafts = [];
  for (const p of pairs) {
    const made = createGearUse({ id: pairId(p.activityId, p.gearId), activityId: p.activityId, gearId: p.gearId });
    if (!made.ok) return err(made.error);
    drafts.push({ key: { collection: GEAR_USES, id: made.value.id }, data: gearUseToData(made.value) });
  }
  const written = await putRecords(ctx, drafts);
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function unlinkUse(ctx: DataContext, activityId: string, gearId: string): Promise<Result<true, string>> {
  const gone = await removeRecord(ctx, { collection: GEAR_USES, id: pairId(activityId, gearId) });
  return gone.ok ? ok(true) : err(reason(gone.error));
}
