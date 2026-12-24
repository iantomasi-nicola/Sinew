import type { DataContext } from "@sinew/data";
import { err, ok, planDomsMove, planDomsRestore, type Result } from "@sinew/domain";
import { readWellness, WELLNESS } from "../checkin/wellness";
import { readSorenessDays, SORENESS } from "./data";
import { setFeeling, setOverallSoreness } from "./actions";

/**
 * The move of the old overall soreness from the Check-in to the soreness screen, and its way back (SNW-2806; the plan itself, and why, is in
 * `@sinew/domain` soreness-migration). Each day is two writes: the destination first, then the source is cleaned. The caller has saved a backup first.
 */
export type MoveReport = Readonly<{ moved: number; conflicts: number }>;

async function read(ctx: DataContext) {
  const [wellness, soreness] = await Promise.all([ctx.store.list(WELLNESS), ctx.store.list(SORENESS)]);
  return { wellness: [...readWellness(wellness).byDay.values()], soreness: [...readSorenessDays(soreness).days.values()] };
}

export async function moveDoms(ctx: DataContext): Promise<Result<MoveReport, string>> {
  const { wellness, soreness } = await read(ctx);
  const plan = planDomsMove(wellness, soreness);
  for (const move of plan.moves) {
    if (move.writeOverall) {
      const copied = await setOverallSoreness(ctx, move.day, move.value);
      if (!copied.ok) return err(copied.error);
    }
    const cleaned = await setFeeling(ctx, move.day, "doms", null);
    if (!cleaned.ok) return err(cleaned.error);
  }
  return ok({ moved: plan.moves.length, conflicts: plan.conflicts.length });
}

export async function restoreDoms(ctx: DataContext): Promise<Result<MoveReport, string>> {
  const { wellness, soreness } = await read(ctx);
  const plan = planDomsRestore(wellness, soreness);
  for (const back of plan.moves) {
    if (back.writeDoms) {
      const copied = await setFeeling(ctx, back.day, "doms", back.value);
      if (!copied.ok) return err(copied.error);
    }
    const cleaned = await setOverallSoreness(ctx, back.day, null);
    if (!cleaned.ok) return err(cleaned.error);
  }
  return ok({ moved: plan.moves.length, conflicts: plan.conflicts.length });
}
