import type { DataContext } from "@sinew/data";
import { AISLES, type Aisle, type ExtraItem, type Food, type ShoppingRow, type StockMovement } from "@sinew/domain";
import { Button, Card, Chip, EmptyState, ErrorState, ProvenanceBadge, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Disclosure } from "../../components/Disclosure";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { reversedIds } from "../pantry/kitchen";
import { undoMovement } from "../pantry/actions";
import { fill, useFormat, type Format } from "../pantry/format";
import { DEFAULT_DAYS, type Kitchen } from "../pantry/kitchen";
import { Problems } from "../pantry/Problems";
import { useKitchen } from "../pantry/useKitchen";
import { buyExtra, buyRow, removeWishes, saveExtra } from "./actions";
import { AddToList } from "./AddToList";
import { SHOPPING_MESSAGES } from "./messages";
import { PriceEditor } from "./PriceEditor";
import styles from "./Shopping.module.css";

/** `/shopping` — the list for the next days, built from the plan and the recipes against the pantry. */
export function Shopping() {
  return <WithRuntime>{(runtime) => <ShoppingScreen runtime={runtime} />}</WithRuntime>;
}

const HORIZONS = [3, 7, 14] as const;

function horizonFrom(value: string | null): number {
  const asNumber = Number(value);
  return HORIZONS.find((h) => h === asNumber) ?? DEFAULT_DAYS;
}

type Done =
  | { readonly kind: "purchase"; readonly purchaseId: string; readonly foodId: string; readonly name: string }
  | { readonly kind: "extra"; readonly extra: ExtraItem }
  | { readonly kind: "text"; readonly text: string; readonly error?: boolean };

function ShoppingScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const [params, setParams] = useSearchParams();
  const days = horizonFrom(params.get("days"));
  const state = useKitchen(runtime, days);
  const [done, setDone] = useState<Done | null>(null);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { kitchen, data } = state;
  const ctx = runtime.data.ctx;
  const say = (text: string, error = false): void => setDone({ kind: "text", text, error });
  const failed = (reason: string): void => say(fill(t("shop.failed"), { reason }), true);

  const buy = async (row: ShoppingRow, food: Food): Promise<void> => {
    const bought = await buyRow(ctx, kitchen, data.movements, row);
    if (!bought.ok) return failed(bought.error);
    setDone({ kind: "purchase", purchaseId: bought.value.purchaseId, foodId: food.id, name: food.name });
  };

  const undoPurchase = async (purchaseId: string, foodId: string, name: string): Promise<void> => {
    const undone = await undoMovement(ctx, data.movements, { id: purchaseId, foodId }, kitchen.today);
    if (!undone.ok) return failed(undone.error);
    say(fill(t("shop.undone"), { name }));
  };

  const buyExtraItem = async (extra: ExtraItem): Promise<void> => {
    const bought = await buyExtra(ctx, extra);
    if (!bought.ok) return failed(bought.error);
    setDone({ kind: "extra", extra });
  };

  const restoreExtra = async (extra: ExtraItem): Promise<void> => {
    const saved = await saveExtra(ctx, extra);
    if (!saved.ok) return failed(saved.error);
    say(fill(t("shop.undone"), { name: extra.name }));
  };

  // Rows by aisle, in the fixed order of the supermarket; foods without one come last.
  const groups = new Map<Aisle | null, { readonly row: ShoppingRow; readonly food: Food }[]>();
  for (const row of kitchen.list.rows) {
    const food = kitchen.foods.get(row.foodId);
    if (food === undefined) continue;
    groups.set(food.aisle, [...(groups.get(food.aisle) ?? []), { row, food }]);
  }
  const order: (Aisle | null)[] = [...AISLES, null];

  const boughtToday = boughtTodayOf(data.movements, kitchen);
  const total = kitchen.grandTotal;

  return (
    <>
      <h1 className={styles["title"]}>{t("shop.title")}</h1>
      <p className={styles["lead"]}>{t("shop.lead")}</p>
      <div className={styles["choices"]} role="group" aria-label={t("shop.horizon")}>
        {HORIZONS.map((h) => (
          <Chip key={h} selected={days === h} onToggle={() => setParams(h === DEFAULT_DAYS ? {} : { days: String(h) }, { replace: true })}>
            {fill(t("shop.days"), { days: String(h) })}
          </Chip>
        ))}
      </div>

      <Card>
        <div className={styles["totalRow"]}>
          <span className={styles["totalLabel"]}>{t("shop.total")}</span>
          {total === null ? (
            <span className={styles["note"]}>{t("shop.totalNone")}</span>
          ) : (
            <span className={styles["totalValue"]}>
              {format.money(total.money)} <ProvenanceBadge provenance={total.estimated ? "estimated" : "measured"} label={total.estimated ? t("shop.estimated") : t("shop.measured")} />
            </span>
          )}
        </div>
        {total !== null && total.missing > 0 && <p className={styles["note"]}>{fill(t("shop.totalPartial"), { count: String(total.missing) })}</p>}
      </Card>

      {done !== null && (
        <div className={done.kind === "text" && done.error === true ? styles["error"] : styles["toast"]} role={done.kind === "text" && done.error === true ? "alert" : "status"}>
          <span>
            {done.kind === "purchase" && fill(t("shop.boughtDone"), { name: done.name })}
            {done.kind === "extra" && fill(t("shop.extraBought"), { name: done.extra.name })}
            {done.kind === "text" && done.text}
          </span>
          {done.kind === "purchase" && (
            <Button variant="text" onClick={() => void undoPurchase(done.purchaseId, done.foodId, done.name)}>
              {t("shop.undo")}
            </Button>
          )}
          {done.kind === "extra" && (
            <Button variant="text" onClick={() => void restoreExtra(done.extra)}>
              {t("shop.undo")}
            </Button>
          )}
        </div>
      )}

      {kitchen.plannedFoods === 0 && (
        <EmptyState title={t("shop.emptyTitle")}>{fill(t("shop.emptyBody"), { days: String(days) })}</EmptyState>
      )}
      {kitchen.plannedFoods > 0 && kitchen.list.rows.length === 0 && <p className={styles["lead"]}>{t("shop.allCovered")}</p>}

      {order.map((aisle) => {
        const entries = groups.get(aisle);
        if (entries === undefined) return null;
        const sorted = [...entries].sort((a, b) => a.food.name.localeCompare(b.food.name));
        return (
          <section key={aisle ?? "none"} className={styles["group"]} aria-label={format.aisle(aisle)}>
            <h2 className={styles["groupTitle"]}>{format.aisle(aisle)}</h2>
            <ul className={styles["list"]}>
              {sorted.map(({ row, food }) => (
                <RowItem key={row.foodId} row={row} food={food} kitchen={kitchen} ctx={ctx} format={format} onBuy={() => void buy(row, food)} onRemoved={() => say(t("shop.removedManual"))} />
              ))}
            </ul>
          </section>
        );
      })}

      {kitchen.extras.length > 0 && (
        <section className={styles["group"]} aria-label={t("shop.extras")}>
          <h2 className={styles["groupTitle"]}>{t("shop.extras")}</h2>
          <ul className={styles["list"]}>
            {[...kitchen.extras]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((extra) => (
                <li key={extra.id} className={styles["item"]}>
                  <div className={styles["main"]}>
                    <span className={styles["name"]}>{extra.name}</span>
                    <span className={styles["why"]}>{extra.expectedPrice === undefined ? t("shop.noPrice") : format.money(extra.expectedPrice)}</span>
                  </div>
                  <div className={styles["side"]}>
                    <Button variant="tonal" aria-label={fill(t("shop.extraLabel"), { name: extra.name })} onClick={() => void buyExtraItem(extra)}>
                      {t("shop.bought")}
                    </Button>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      )}

      <Disclosure title={t("shop.add")}>
        <AddToList ctx={ctx} foods={kitchen.foods} today={kitchen.today} onDone={(text) => say(text)} />
      </Disclosure>

      {boughtToday.length > 0 && (
        <Disclosure title={fill(t("shop.today"), { count: String(boughtToday.length) })}>
          <ul className={styles["list"]}>
            {boughtToday.map(({ movement, food }) => (
              <li key={movement.id} className={styles["item"]}>
                <div className={styles["main"]}>
                  <span className={styles["name"]}>{food.name}</span>
                  <span className={styles["why"]}>{format.quantity(movement.quantity)}</span>
                </div>
                <div className={styles["side"]}>
                  <Button variant="text" aria-label={fill(t("shop.undoLabel"), { name: food.name })} onClick={() => void undoPurchase(movement.id, food.id, food.name)}>
                    {t("shop.undo")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}

      {kitchen.list.coveredByHome.length > 0 && (
      <Disclosure title={fill(t("shop.covered"), { count: String(kitchen.list.coveredByHome.length) })}>
        <ul className={styles["list"]}>
          {kitchen.list.coveredByHome.map((covered) => (
            <li key={covered.foodId} className={styles["item"]}>
              <div className={styles["main"]}>
                <span className={styles["name"]}>{kitchen.foods.get(covered.foodId)?.name ?? covered.foodId}</span>
                <span className={styles["why"]}>{fill(t("shop.coveredRow"), { needed: format.quantity(covered.needed), covered: format.quantity(covered.covered) })}</span>
              </div>
            </li>
          ))}
        </ul>
      </Disclosure>
      )}

      <Problems problems={kitchen.problems} foods={kitchen.foods} />
    </>
  );
}

type Purchased = Exclude<StockMovement, { readonly kind: "reversal" }>;

/** The purchases of today that are still in force, newest id last: what «Comprati oggi» lets you undo, even after a reload. */
function boughtTodayOf(movements: readonly StockMovement[], kitchen: Kitchen): readonly { readonly movement: Purchased; readonly food: Food }[] {
  const undone = reversedIds(movements);
  const out: { readonly movement: Purchased; readonly food: Food }[] = [];
  for (const movement of movements) {
    if (movement.kind !== "purchase" || movement.day !== kitchen.today || undone.has(movement.id)) continue;
    const food = kitchen.foods.get(movement.foodId);
    if (food !== undefined) out.push({ movement, food });
  }
  return out.sort((a, b) => a.food.name.localeCompare(b.food.name));
}

interface RowProps {
  readonly row: ShoppingRow;
  readonly food: Food;
  readonly kitchen: Kitchen;
  readonly ctx: DataContext;
  readonly format: Format;
  readonly onBuy: () => void;
  readonly onRemoved: () => void;
}

function RowItem({ row, food, kitchen, ctx, format, onBuy, onRemoved }: RowProps) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const price = kitchen.prices.get(food.id);
  const wishes = kitchen.openWishes.get(food.id) ?? [];
  const packs = row.purchase.packs;
  const amount =
    packs === null
      ? format.quantity(row.purchase.quantity)
      : fill(t("shop.packs"), { packs: `${format.number(packs)} ${format.unit("pack", packs)}`, quantity: format.quantity(row.purchase.quantity) });

  return (
    <li className={styles["item"]}>
      <div className={styles["main"]}>
        <span className={styles["name"]}>
          <span>{food.name}</span>
          {wishes.length > 0 && <span className={styles["tag"]}>{t("shop.manual")}</span>}
        </span>
        <span className={styles["amount"]}>{amount}</span>
        <span className={styles["why"]}>
          {row.covered.amount > 0 ? fill(t("shop.why"), { needed: format.quantity(row.needed), covered: format.quantity(row.covered) }) : fill(t("shop.whyNone"), { needed: format.quantity(row.needed) })}
        </span>
      </div>
      <div className={styles["side"]}>
        {row.cost === null ? (
          <span className={styles["note"]}>{t("shop.noPrice")}</span>
        ) : (
          <span className={styles["cost"]}>
            {format.money(row.cost.money)} <ProvenanceBadge provenance={row.cost.estimated ? "estimated" : "measured"} label={row.cost.estimated ? t("shop.estimated") : t("shop.measured")} />
          </span>
        )}
        <Button variant="tonal" aria-label={fill(t("shop.boughtLabel"), { name: food.name })} onClick={onBuy}>
          {t("shop.bought")}
        </Button>
      </div>
      <div className={styles["detail"]}>
        <details className={styles["more"]}>
          <summary>{t("shop.priceSection")}</summary>
          <div className={styles["moreBody"]}>
            <PriceEditor ctx={ctx} food={food} price={price} today={kitchen.today} />
            {wishes.length > 0 && (
              <div>
                <Button
                  variant="text"
                  onClick={() =>
                    void removeWishes(ctx, wishes).then((removed) => {
                      if (removed.ok) onRemoved();
                    })
                  }
                >
                  {t("shop.removeManual")}
                </Button>
              </div>
            )}
          </div>
        </details>
      </div>
    </li>
  );
}
