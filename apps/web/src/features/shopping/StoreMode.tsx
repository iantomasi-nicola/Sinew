import { type Aisle, type ExtraItem, type Food, type ShoppingRow } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, EmptyState, ErrorState, List, ListItem, Metric, PageHeader, ProvenanceBadge, QuietRow, Section, Sheet, Skeleton } from "@sinew/ui";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { swipeOf } from "../gestures/swipeOf";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { DEFAULT_DAYS, type Kitchen, type KitchenData } from "../pantry/kitchen";
import { fill, useFormat, type Format } from "../pantry/format";
import { useKitchen } from "../pantry/useKitchen";
import { useWakeLock } from "../workout/useWakeLock";
import { AddSheet } from "./AddSheet";
import { usualPurchases } from "./usual";
import { AisleOrderSheet } from "./AisleOrderSheet";
import { useAisleOrder } from "./aisle-order";
import { boughtTodayOf } from "./bought";
import { SHOPPING_MESSAGES } from "./messages";
import { proposedPurchase } from "./purchase";
import { receiptOf } from "./receipt";
import styles from "./Shopping.module.css";
import { ShoppingSnackbar, useShoppingActions } from "./useShoppingActions";

/**
 * `/shopping/store` — the list as it is used in the aisles: big rows by aisle, one tap puts a row in the cart (it is a real purchase in the
 * ledger, so it survives a reload and works offline), another tap on a row in the cart puts it back. «Finisci la spesa» shows what was bought,
 * what is left and what it came to. The screen stays awake while it is open.
 */
export function StoreMode() {
  return <WithRuntime>{(runtime) => <StoreScreen runtime={runtime} />}</WithRuntime>;
}

function StoreScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useFormat();
  const [params] = useSearchParams();
  const asked = Number(params.get("days"));
  const state = useKitchen(runtime, Number.isInteger(asked) && asked > 0 && asked <= 31 ? asked : DEFAULT_DAYS);
  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  return <StoreView runtime={runtime} kitchen={state.kitchen} data={state.data} />;
}

function StoreView({ runtime, kitchen, data }: { readonly runtime: AppRuntime; readonly kitchen: Kitchen; readonly data: KitchenData }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  useWakeLock(true);
  const actions = useShoppingActions(runtime, kitchen, data);
  const { buy, undoPurchase, buyExtraItem, undoExtra } = actions;

  const days = params.get("days");
  const base = `/shopping/store${days === null ? "" : `?days=${encodeURIComponent(days)}`}`;
  const sheetHref = (sheet: "add" | "finish" | "aisles"): string => `${base}${days === null ? "?" : "&"}sheet=${sheet}`;

  const groups = new Map<Aisle | null, { readonly row: ShoppingRow; readonly food: Food }[]>();
  for (const row of kitchen.list.rows) {
    const food = kitchen.foods.get(row.foodId);
    if (food !== undefined) groups.set(food.aisle, [...(groups.get(food.aisle) ?? []), { row, food }]);
  }
  const [aisleOrder, setAisleOrder] = useAisleOrder();
  const order: (Aisle | null)[] = [...aisleOrder, null];
  const extras = [...kitchen.extras].sort((a, b) => a.name.localeCompare(b.name));
  const cart = boughtTodayOf(data.movements, kitchen);
  const inCart = cart.length + kitchen.extrasBoughtToday.length;
  const left = kitchen.list.rows.length + extras.length;
  const nothingAtAll = left === 0 && inCart === 0;

  return (
    <>
      <PageHeader
        back={<BackLink to="/shopping">{t("shop.title")}</BackLink>}
        title={t("store.title")}
        subtitle={t("store.lead")}
        action={
          <Link className={buttonClassName("tonal")} to={sheetHref("add")}>
            {t("store.add")}
          </Link>
        }
      />
      {nothingAtAll && <EmptyState title={t("shop.allCovered")} />}
      {!nothingAtAll && <p className={styles["note"]}>{fill(t("store.progress"), { done: format.number(inCart), left: format.number(left) })}</p>}
      {!nothingAtAll && (
        <QuietRow>
          <Link to={sheetHref("aisles")}>{t("aisles.link")}</Link>
        </QuietRow>
      )}

      {order.map((aisle) => {
        const entries = groups.get(aisle);
        if (entries === undefined) return null;
        const sorted = [...entries].sort((a, b) => a.food.name.localeCompare(b.food.name));
        return (
          <Section key={aisle ?? "none"} title={format.aisle(aisle)} meta={format.number(sorted.length)}>
            <List label={format.aisle(aisle)}>
              {sorted.map(({ row, food }) => (
                <StoreRow key={row.foodId} row={row} food={food} format={format} onTick={() => void buy(row, food, proposedPurchase(row))} />
              ))}
            </List>
          </Section>
        );
      })}

      {extras.length > 0 && (
        <Section title={t("shop.extras")} meta={format.number(extras.length)}>
          <List label={t("shop.extras")}>
            {extras.map((extra) => (
              <ListItem
                key={extra.id}
                large
                onSwipeAway={() => void buyExtraItem(extra)}
                {...swipeOf("shop.buy")}
                title={
                  <button type="button" aria-pressed="false" onClick={() => void buyExtraItem(extra)}>
                    {extra.name}
                  </button>
                }
                {...(extra.expectedPrice === undefined ? {} : { value: format.money(extra.expectedPrice) })}
              />
            ))}
          </List>
        </Section>
      )}

      {inCart > 0 && (
        <Section title={t("store.cart")} meta={format.number(inCart)}>
          <List label={t("store.cart")}>
            {cart.map(({ movement, food }) => (
              <ListItem
                key={movement.id}
                large
                muted
                onSwipeAway={() => void undoPurchase(movement.id, food.id, food.name)}
                {...swipeOf("shop.putBack")}
                title={
                  <button type="button" aria-pressed="true" aria-label={fill(t("store.cartRow"), { name: food.name })} onClick={() => void undoPurchase(movement.id, food.id, food.name)}>
                    {food.name}
                  </button>
                }
                value={format.quantity(movement.quantity)}
              />
            ))}
            {kitchen.extrasBoughtToday.map(({ extra }) => (
              <ExtraInCart key={extra.id} extra={extra} label={fill(t("store.cartRow"), { name: extra.name })} onUndo={() => void undoExtra(extra, undefined)} />
            ))}
          </List>
        </Section>
      )}

      <ActionBar
        sticky
        label={t("store.finish")}
        primary={
          <Link className={buttonClassName("filled")} to={sheetHref("finish")}>
            {t("store.finish")}
          </Link>
        }
      />

      {params.get("sheet") === "finish" && <FinishSheet kitchen={kitchen} data={data} format={format} onClose={() => void navigate(base)} onLeave={() => void navigate("/shopping")} />}
      {params.get("sheet") === "aisles" && <AisleOrderSheet order={aisleOrder} format={format} onChange={setAisleOrder} onClose={() => void navigate(base)} />}
      {params.get("sheet") === "add" && (
        <AddSheet ctx={runtime.data.ctx} foods={kitchen.foods} today={kitchen.today} usual={usualPurchases(data.movements, kitchen.foods)} first="extra" onDone={(text) => actions.say(text)} onClose={() => void navigate(base)} />
      )}
      <ShoppingSnackbar actions={actions} />
    </>
  );
}

function ExtraInCart({ extra, label, onUndo }: { readonly extra: ExtraItem; readonly label: string; readonly onUndo: () => void }) {
  return (
    <ListItem
      large
      muted
      onSwipeAway={onUndo}
      {...swipeOf("shop.putBack")}
      title={
        <button type="button" aria-pressed="true" aria-label={label} onClick={onUndo}>
          {extra.name}
        </button>
      }
    />
  );
}

interface StoreRowProps {
  readonly row: ShoppingRow;
  readonly food: Food;
  readonly format: Format;
  readonly onTick: () => void;
}

/** One big row: the name, and in front of it what to take (packs when the food has them, the exact quantity under it). The whole row is the tap. */
function StoreRow({ row, food, format, onTick }: StoreRowProps) {
  const packs = row.purchase.packs;
  return (
    <ListItem
      large
      onSwipeAway={onTick}
      {...swipeOf("shop.buy")}
      title={
        <button type="button" aria-pressed="false" onClick={onTick}>
          {food.name}
        </button>
      }
      {...(food.brand === undefined || food.brand === null ? {} : { description: food.brand })}
      value={packs === null ? format.quantity(row.purchase.quantity) : `${format.number(packs)} ${format.unit("pack", packs)}`}
      {...(packs === null ? {} : { valueNote: format.quantity(row.purchase.quantity) })}
    />
  );
}

interface FinishProps {
  readonly kitchen: Kitchen;
  readonly data: KitchenData;
  readonly format: Format;
  readonly onClose: () => void;
  readonly onLeave: () => void;
}

/** «Finisci la spesa»: what is in the cart, what stays on the list and what it came to (never a zero for a price nobody knows). */
function FinishSheet({ kitchen, data, format, onClose, onLeave }: FinishProps) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const bought = boughtTodayOf(data.movements, kitchen);
  const extrasBought = kitchen.extrasBoughtToday.map((entry) => entry.extra);
  const left = kitchen.list.rows.flatMap((row) => {
    const food = kitchen.foods.get(row.foodId);
    return food === undefined ? [] : [{ row, food }];
  });
  const leftExtras = kitchen.extras;
  const receipt = receiptOf(
    bought.map(({ movement }) => (movement.paid === undefined ? {} : { paid: movement.paid })),
    extrasBought,
  );
  const nothingBought = bought.length + extrasBought.length === 0;
  const leftCount = left.length + leftExtras.length;

  return (
    <Sheet
      title={t("store.finishTitle")}
      {...(leftCount === 0 && !nothingBought ? { subtitle: t("store.allDone") } : {})}
      closeLabel={t("shop.close")}
      onClose={onClose}
      actions={<ActionBar label={t("store.finishTitle")} primary={<Button onClick={onLeave}>{t("store.back")}</Button>} />}
    >
      {nothingBought ? (
        <p className={styles["note"]}>{t("store.nothing")}</p>
      ) : (
        <Metric
          size="display"
          label={t("store.spent")}
          value={receipt.total === null ? null : format.money(receipt.total)}
          note={
            receipt.total === null ? (
              t("store.spentNone")
            ) : (
              <>
                {receipt.estimated && <ProvenanceBadge provenance="estimated" label={t("shop.estimated")} />}
                {receipt.missing > 0 && <span>{fill(t("store.spentMissing"), { count: String(receipt.missing) })}</span>}
              </>
            )
          }
        />
      )}
      {!nothingBought && (
        <Section title={fill(t("store.bought"), { count: String(bought.length + extrasBought.length) })}>
          <List>
            {bought.map(({ movement, food }) => (
              <ListItem key={movement.id} title={food.name} value={format.quantity(movement.quantity)} />
            ))}
            {extrasBought.map((extra) => (
              <ListItem key={extra.id} title={extra.name} />
            ))}
          </List>
        </Section>
      )}
      {leftCount > 0 && (
        <Section title={fill(t("store.left"), { count: String(leftCount) })}>
          <List>
            {left.map(({ row, food }) => (
              <ListItem key={row.foodId} title={food.name} value={format.quantity(row.purchase.quantity)} />
            ))}
            {leftExtras.map((extra) => (
              <ListItem key={extra.id} title={extra.name} />
            ))}
          </List>
        </Section>
      )}
    </Sheet>
  );
}
