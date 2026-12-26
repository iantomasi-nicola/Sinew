import { planItemToData, plannedToData, type ExtraPurchase } from "@sinew/data";
import type { ExtraItem, Food, PlannedConsumption, ShoppingRow, Supplement } from "@sinew/domain";
import { Button, Snackbar } from "@sinew/ui";
import { useState, type ReactNode } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { putRecords, undoMovement, type Item } from "../pantry/actions";
import { fill } from "../pantry/format";
import type { Kitchen, KitchenData } from "../pantry/kitchen";
import { addSupplementExtra, buyExtra, buyRow, removeExtra, removeWishes, undoBuyExtra } from "./actions";
import { SHOPPING_MESSAGES } from "./messages";
import { rewritten, type Scope } from "./substitute";
import type { ActualPurchase } from "./purchase";

/** What the snackbar says and undoes after the last action of the list. */
export type Done =
  | { readonly kind: "purchase"; readonly purchaseId: string; readonly foodId: string; readonly name: string; readonly partial: boolean }
  | { readonly kind: "extra"; readonly extra: ExtraItem; readonly previous: ExtraPurchase | undefined }
  | { readonly kind: "substitute"; readonly from: string; readonly to: string; readonly restore: readonly Item[] }
  | { readonly kind: "supplement"; readonly extraId: string; readonly name: string }
  | { readonly kind: "removed"; readonly name: string; readonly restore: readonly Item[] }
  | { readonly kind: "text"; readonly text: string; readonly error?: boolean };

/**
 * The writes of the shopping list, shared by the list and by the supermarket mode so that both do the same thing the same way:
 * tick a row (one atomic purchase), undo it (a reversal), tick an extra (its last purchase) and undo that. Each one leaves a `Done`
 * for the one snackbar with the one «Annulla».
 */
export function useShoppingActions(runtime: AppRuntime, kitchen: Kitchen, data: KitchenData) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const [done, setDone] = useState<Done | null>(null);
  const ctx = runtime.data.ctx;

  const say = (text: string, error = false): void => setDone({ kind: "text", text, error });
  const failed = (reason: string): void => say(fill(t("shop.failed"), { reason }), true);

  /** Writes the purchase (the list's own, or one corrected by the person); resolves with the reason when it did not work. */
  const buy = async (row: ShoppingRow, food: Food, actual: ActualPurchase): Promise<string | null> => {
    const bought = await buyRow(ctx, kitchen, data.movements, row, actual);
    if (!bought.ok) {
      failed(bought.error);
      return bought.error;
    }
    setDone({ kind: "purchase", purchaseId: bought.value.purchaseId, foodId: food.id, name: food.name, partial: !actual.complete });
    return null;
  };

  const undoPurchase = async (purchaseId: string, foodId: string, name: string): Promise<void> => {
    const undone = await undoMovement(ctx, data.movements, { id: purchaseId, foodId }, kitchen.today);
    if (!undone.ok) return failed(undone.error);
    say(fill(t("shop.undone"), { name }));
  };

  const buyExtraItem = async (extra: ExtraItem): Promise<void> => {
    const last = kitchen.extraLast.get(extra.id);
    // Only today's own record is rewritten (and restored by Undo); an older purchase stays in the history.
    const previous = last?.day === kitchen.today ? last : undefined;
    const bought = await buyExtra(ctx, extra, kitchen.today, previous);
    if (!bought.ok) return failed(bought.error);
    setDone({ kind: "extra", extra, previous });
  };

  const undoExtra = async (extra: ExtraItem, previous: ExtraPurchase | undefined): Promise<void> => {
    const undone = await undoBuyExtra(ctx, extra, previous, kitchen.today);
    if (!undone.ok) return failed(undone.error);
    say(fill(t("shop.undone"), { name: extra.name }));
  };

  /**
   * Replace a food on the list: what was added by hand moves to the new food and, only when the person chose so, the plan items that are
   * the food itself. ONE atomic write; the undo writes the old records back (same ids), so «Annulla» is one tap.
   */
  const substitute = async (from: Food, to: Food, scope: Scope, withPlan: boolean): Promise<string | null> => {
    const next = rewritten(scope, to, withPlan);
    const asItems = (wishes: typeof scope.wishes, plan: typeof scope.planItems): Item[] => [
      ...wishes.map((w) => ({ collection: "planned_consumption", id: w.id, data: plannedToData(w) })),
      ...plan.map((p) => ({ collection: "plan_items", id: p.id, data: planItemToData(p) })),
    ];
    const written = await putRecords(ctx, asItems(next.wishes, next.planItems));
    if (!written.ok) {
      failed(written.error);
      return written.error;
    }
    const touched = new Set(next.planItems.map((p) => p.id));
    setDone({ kind: "substitute", from: from.name, to: to.name, restore: asItems(scope.wishes, scope.planItems.filter((p) => touched.has(p.id))) });
    return null;
  };

  const undoSubstitute = async (restore: readonly Item[], from: string): Promise<void> => {
    const restored = await putRecords(ctx, restore);
    if (!restored.ok) return failed(restored.error);
    say(fill(t("shop.undone"), { name: from }));
  };

  /** Takes a row that was added by hand off the list (its wishes are removed); «Annulla» writes them back with the same ids. */
  const removeFromList = async (food: Food, wishes: readonly PlannedConsumption[]): Promise<void> => {
    if (wishes.length === 0) return say(t("shop.removeFromPlan"));
    const restore = wishes.map((w) => ({ collection: "planned_consumption", id: w.id, data: plannedToData(w) }));
    const removed = await removeWishes(ctx, wishes);
    if (!removed.ok) return failed(removed.error);
    setDone({ kind: "removed", name: food.name, restore });
  };

  /** «Buy it again» from a supplement that is running low: one tap, one extra. */
  const addSupplement = async (supplement: Supplement): Promise<void> => {
    const added = await addSupplementExtra(ctx, supplement);
    if (!added.ok) return failed(added.error);
    setDone({ kind: "supplement", extraId: added.value.id, name: supplement.name });
  };

  const undoSupplement = async (extraId: string, name: string): Promise<void> => {
    const removed = await removeExtra(ctx, extraId);
    if (!removed.ok) return failed(removed.error);
    say(fill(t("shop.undone"), { name }));
  };

  const undoRemoval = async (restore: readonly Item[], name: string): Promise<void> => {
    const restored = await putRecords(ctx, restore);
    if (!restored.ok) return failed(restored.error);
    say(fill(t("shop.undone"), { name }));
  };

  return { done, setDone, say, failed, removeFromList, undoRemoval, addSupplement, undoSupplement, buy, undoPurchase, buyExtraItem, undoExtra, substitute, undoSubstitute };
}

/** The one snackbar of a shopping screen: what just happened, with «Annulla» when it can be taken back. */
export function ShoppingSnackbar({ actions }: { readonly actions: ReturnType<typeof useShoppingActions> }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const { done } = actions;
  if (done === null) return null;
  const undo = (run: () => void): ReactNode => (
    <Button variant="text" onClick={run}>
      {t("shop.undo")}
    </Button>
  );
  return (
    <Snackbar
      error={done.kind === "text" && done.error === true}
      {...(done.kind === "purchase"
        ? { action: undo(() => void actions.undoPurchase(done.purchaseId, done.foodId, done.name)) }
        : done.kind === "extra"
          ? { action: undo(() => void actions.undoExtra(done.extra, done.previous)) }
          : done.kind === "substitute"
            ? { action: undo(() => void actions.undoSubstitute(done.restore, done.from)) }
            : done.kind === "supplement"
              ? { action: undo(() => void actions.undoSupplement(done.extraId, done.name)) }
              : done.kind === "removed"
                ? { action: undo(() => void actions.undoRemoval(done.restore, done.name)) }
                : {})}
    >
      {done.kind === "purchase" && fill(t(done.partial ? "shop.boughtPartial" : "shop.boughtDone"), { name: done.name })}
      {done.kind === "extra" && fill(t("shop.extraBought"), { name: done.extra.name })}
      {done.kind === "substitute" && fill(t("sub.done"), { from: done.from, to: done.to })}
      {done.kind === "supplement" && fill(t("shop.suppAdded"), { name: done.name })}
      {done.kind === "removed" && fill(t("shop.removedNamed"), { name: done.name })}
      {done.kind === "text" && done.text}
    </Snackbar>
  );
}
