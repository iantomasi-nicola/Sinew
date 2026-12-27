import { err, ok, type PlanError, type PlanItem, type Result } from "@sinew/domain";
import { without } from "./mealplan";

/**
 * Skips an entry (a meal planned and not eaten) or puts it back to be eaten; putting back leaves no trace of the flag. The screen
 * does not offer it for an entry already eaten: that is a fact, the person takes it back first.
 */
export function setSkipped(items: readonly PlanItem[], id: string, skipped: boolean): Result<readonly PlanItem[], PlanError> {
  const target = items.find((i) => i.id === id);
  if (target === undefined) return err("unknown-item");
  const next: PlanItem = Object.freeze({ ...without(target, "skipped"), ...(skipped ? { skipped: true } : {}) });
  return ok(items.map((i) => (i === target ? next : i)));
}
