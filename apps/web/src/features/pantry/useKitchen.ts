import {
  extraPurchaseFromData,
  foodFromData,
  foodPriceFromData,
  mealLogFromData,
  movementFromData,
  planItemFromData,
  plannedFromData,
  recipeFromData,
  shoppingExtraFromData,
} from "@sinew/data";
import { useEffect, useMemo, useState } from "react";
import { useCollection, type CollectionState } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { computeKitchen, todayOf, type Kitchen, type KitchenData } from "./kitchen";
import { readRows } from "./read";

export type KitchenState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly kitchen: Kitchen; readonly data: KitchenData };

/** Today in the person's time zone, read again when the app comes back to the foreground (it may have been left open overnight). */
export function useToday(runtime: AppRuntime): ReturnType<typeof todayOf> {
  const [now, setNow] = useState(() => runtime.data.ctx.now());
  useEffect(() => {
    const refresh = (): void => setNow(runtime.data.ctx.now());
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [runtime]);
  return todayOf(now);
}

function failure(states: readonly CollectionState[]): string | null {
  for (const state of states) if (state.status === "failed") return state.message;
  return null;
}

/**
 * The kitchen over the next `days` days, live: it is computed again after every local write and every sync.
 * Rows the bridges refuse are set aside and reported (see `Problem`).
 */
export function useKitchen(runtime: AppRuntime, days: number): KitchenState {
  const today = useToday(runtime);
  const foods = useCollection(runtime, "foods");
  const movements = useCollection(runtime, "stock_movements");
  const plan = useCollection(runtime, "plan_items");
  const recipes = useCollection(runtime, "recipes");
  const wishes = useCollection(runtime, "planned_consumption");
  const log = useCollection(runtime, "meal_log");
  const prices = useCollection(runtime, "food_prices");
  const extras = useCollection(runtime, "shopping_extras");
  const extraBuys = useCollection(runtime, "extra_purchases");

  return useMemo<KitchenState>(() => {
    const all = [foods, movements, plan, recipes, wishes, log, prices, extras, extraBuys] as const;
    const failed = failure(all);
    if (failed !== null) return { status: "failed", message: failed };
    if (foods.status !== "ready" || movements.status !== "ready" || plan.status !== "ready" || recipes.status !== "ready" || wishes.status !== "ready" || log.status !== "ready" || prices.status !== "ready" || extras.status !== "ready" || extraBuys.status !== "ready") {
      return { status: "loading" };
    }
    const f = readRows("foods", foods.records, foodFromData);
    const m = readRows("stock_movements", movements.records, movementFromData);
    const p = readRows("plan_items", plan.records, planItemFromData);
    const r = readRows("recipes", recipes.records, recipeFromData);
    const w = readRows("planned_consumption", wishes.records, plannedFromData);
    const l = readRows("meal_log", log.records, mealLogFromData);
    const pr = readRows("food_prices", prices.records, foodPriceFromData);
    const e = readRows("shopping_extras", extras.records, shoppingExtraFromData);
    const eb = readRows("extra_purchases", extraBuys.records, extraPurchaseFromData);
    const data: KitchenData = {
      foods: f.items,
      movements: m.items,
      plan: p.items,
      recipes: r.items,
      wishes: w.items,
      log: l.items,
      prices: pr.items,
      extras: e.items,
      extraPurchases: eb.items,
      unreadable: [...f.unreadable, ...m.unreadable, ...p.unreadable, ...r.unreadable, ...w.unreadable, ...l.unreadable, ...pr.unreadable, ...e.unreadable, ...eb.unreadable],
    };
    return { status: "ready", kitchen: computeKitchen(data, today, days), data };
  }, [foods, movements, plan, recipes, wishes, log, prices, extras, extraBuys, today, days]);
}
