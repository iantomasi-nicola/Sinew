import { AISLES, type Aisle, type ExtraItem, type Food, type ShoppingRow, type StockMovement } from "@sinew/domain";
import { Badge, Button, buttonClassName, Card, Disclosure, EmptyState, ErrorState, IconButton, List, ListItem, Metric, PageHeader, ProvenanceBadge, Section, SegmentedControl, Skeleton, Snackbar, Split } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import { Icon } from "../../icons/Icon";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { reversedIds } from "../pantry/kitchen";
import { undoMovement } from "../pantry/actions";
import { fill, useFormat, type Format } from "../pantry/format";
import { DEFAULT_DAYS, type Kitchen } from "../pantry/kitchen";
import { Problems } from "../pantry/Problems";
import { useKitchen } from "../pantry/useKitchen";
import { buyExtra, buyRow, saveExtra } from "./actions";
import { proposedPurchase, type ActualPurchase } from "./purchase";
import { listAsText, shareText } from "./share";
import { AddSheet } from "./AddSheet";
import { SHOPPING_MESSAGES } from "./messages";
import { RowSheet } from "./RowSheet";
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
  | { readonly kind: "purchase"; readonly purchaseId: string; readonly foodId: string; readonly name: string; readonly partial: boolean }
  | { readonly kind: "extra"; readonly extra: ExtraItem }
  | { readonly kind: "text"; readonly text: string; readonly error?: boolean };

function ShoppingScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const days = horizonFrom(params.get("days"));
  const state = useKitchen(runtime, days);
  const [done, setDone] = useState<Done | null>(null);
  const sheet = params.get("sheet");
  const sheetFood = params.get("food");
  /** The address of this list with the given sheet open (or none): the days stay, every sheet is a place of its own. */
  const href = (change: { readonly sheet?: "add" | "row"; readonly food?: string } = {}): string => {
    const next = new URLSearchParams();
    if (days !== DEFAULT_DAYS) next.set("days", String(days));
    if (change.sheet !== undefined) next.set("sheet", change.sheet);
    if (change.food !== undefined) next.set("food", change.food);
    const query = next.toString();
    return `/shopping${query === "" ? "" : `?${query}`}`;
  };
  const close = (): void => void navigate(href());

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { kitchen, data } = state;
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

  const share = async (): Promise<void> => {
    const groupsOfText = order.flatMap((aisle) => {
      const entries = groups.get(aisle);
      if (entries === undefined) return [];
      const lines = [...entries]
        .sort((a, b) => a.food.name.localeCompare(b.food.name))
        .map(({ row, food }) => {
          const packs = row.purchase.packs;
          const amount = packs === null ? format.quantity(row.purchase.quantity) : `${format.number(packs)} ${format.unit("pack", packs)} (${format.quantity(row.purchase.quantity)})`;
          return `${food.name}: ${amount}`;
        });
      return [{ heading: format.aisle(aisle), lines }];
    });
    const extras = [...kitchen.extras].sort((a, b) => a.name.localeCompare(b.name)).map((extra) => extra.name);
    const text = listAsText(t("shop.title"), [...groupsOfText, { heading: t("shop.extras"), lines: extras }]);
    const result = await shareText(t("shop.title"), text);
    if (result === "copied") say(t("shop.copied"));
    else if (result === "failed") say(t("shop.shareFailed"), true);
  };

  const openRow = sheet === "row" ? kitchen.list.rows.find((r) => r.foodId === sheetFood) : undefined;
  const openFood = openRow === undefined ? undefined : kitchen.foods.get(openRow.foodId);
  const boughtToday = boughtTodayOf(data.movements, kitchen);
  const total = kitchen.grandTotal;

  const summary = (
    <Card>
      <SegmentedControl
        layout="fill"
        label={t("shop.horizon")}
        value={String(days)}
        options={HORIZONS.map((h) => ({ value: String(h), label: fill(t("shop.days"), { days: String(h) }) }))}
        onChange={(value) => setParams(Number(value) === DEFAULT_DAYS ? {} : { days: value }, { replace: true })}
      />
      <Metric
        size="display"
        label={t("shop.total")}
        value={total === null ? null : format.money(total.money)}
        {...(total === null
          ? { note: t("shop.totalNone") }
          : {
              note: (
                <>
                  <ProvenanceBadge provenance={total.estimated ? "estimated" : "measured"} label={total.estimated ? t("shop.estimated") : t("shop.measured")} />
                  {total.missing > 0 && <span>{fill(t("shop.totalPartial"), { count: String(total.missing) })}</span>}
                </>
              ),
            })}
      />
      {kitchen.list.rows.length + kitchen.extras.length > 0 && (
        <Button variant="tonal" onClick={() => void share()}>
          {t("shop.share")}
        </Button>
      )}
    </Card>
  );

  return (
    <>
      <PageHeader
        title={t("shop.title")}
        subtitle={t("shop.lead")}
        action={
          <Link className={buttonClassName("tonal")} to={href({ sheet: "add" })}>
            {t("shop.add")}
          </Link>
        }
      />
      <Split aside={summary}>
        {kitchen.plannedFoods === 0 && <EmptyState title={t("shop.emptyTitle")}>{fill(t("shop.emptyBody"), { days: String(days) })}</EmptyState>}
        {kitchen.plannedFoods > 0 && kitchen.list.rows.length === 0 && <p className={styles["note"]}>{t("shop.allCovered")}</p>}

        {order.map((aisle) => {
          const entries = groups.get(aisle);
          if (entries === undefined) return null;
          const sorted = [...entries].sort((a, b) => a.food.name.localeCompare(b.food.name));
          return (
            <Section key={aisle ?? "none"} title={format.aisle(aisle)} meta={format.number(sorted.length)}>
              <List label={format.aisle(aisle)}>
                {sorted.map(({ row, food }) => (
                  <RowItem key={row.foodId} row={row} food={food} kitchen={kitchen} format={format} href={href({ sheet: "row", food: food.id })} onBuy={(actual) => buy(row, food, actual)} />
                ))}
              </List>
            </Section>
          );
        })}

        {kitchen.extras.length > 0 && (
          <Section title={t("shop.extras")} meta={format.number(kitchen.extras.length)}>
            <List label={t("shop.extras")}>
              {[...kitchen.extras]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((extra) => (
                  <ListItem
                    key={extra.id}
                    title={extra.name}
                    value={extra.expectedPrice === undefined ? undefined : format.money(extra.expectedPrice)}
                    {...(extra.expectedPrice === undefined ? { valueNote: t("shop.noPrice") } : {})}
                    action={<BoughtButton label={fill(t("shop.extraLabel"), { name: extra.name })} onClick={() => void buyExtraItem(extra)} />}
                  />
                ))}
            </List>
          </Section>
        )}

        {boughtToday.length > 0 && (
          <Disclosure title={fill(t("shop.today"), { count: String(boughtToday.length) })}>
            <List>
              {boughtToday.map(({ movement, food }) => (
                <ListItem
                  key={movement.id}
                  title={food.name}
                  value={format.quantity(movement.quantity)}
                  action={
                    <Button variant="text" aria-label={fill(t("shop.undoLabel"), { name: food.name })} onClick={() => void undoPurchase(movement.id, food.id, food.name)}>
                      {t("shop.undo")}
                    </Button>
                  }
                />
              ))}
            </List>
          </Disclosure>
        )}

        {kitchen.list.coveredByHome.length > 0 && (
          <Disclosure title={fill(t("shop.covered"), { count: String(kitchen.list.coveredByHome.length) })}>
            <List>
              {kitchen.list.coveredByHome.map((covered) => (
                <ListItem
                  key={covered.foodId}
                  title={kitchen.foods.get(covered.foodId)?.name ?? covered.foodId}
                  description={fill(t("shop.coveredRow"), { needed: format.quantity(covered.needed), covered: format.quantity(covered.covered) })}
                />
              ))}
            </List>
          </Disclosure>
        )}

        <Problems problems={kitchen.problems} foods={kitchen.foods} />
      </Split>

      {sheet === "add" && <AddSheet ctx={ctx} foods={kitchen.foods} today={kitchen.today} onDone={(text) => say(text)} onClose={close} />}
      {openRow !== undefined && openFood !== undefined && (
        <RowSheet
          key={openRow.foodId}
          ctx={ctx}
          food={openFood}
          row={openRow}
          price={kitchen.prices.get(openFood.id)}
          today={kitchen.today}
          wishes={kitchen.openWishes.get(openFood.id) ?? []}
          onClose={close}
          onBuy={(actual) => buy(openRow, openFood, actual)}
          onRemoved={() => say(t("shop.removedManual"))}
        />
      )}

      {done !== null && (
        <Snackbar
          error={done.kind === "text" && done.error === true}
          {...(done.kind === "purchase"
            ? {
                action: (
                  <Button variant="text" onClick={() => void undoPurchase(done.purchaseId, done.foodId, done.name)}>
                    {t("shop.undo")}
                  </Button>
                ),
              }
            : done.kind === "extra"
              ? {
                  action: (
                    <Button variant="text" onClick={() => void restoreExtra(done.extra)}>
                      {t("shop.undo")}
                    </Button>
                  ),
                }
              : {})}
        >
          {done.kind === "purchase" && fill(t(done.partial ? "shop.boughtPartial" : "shop.boughtDone"), { name: done.name })}
          {done.kind === "extra" && fill(t("shop.extraBought"), { name: done.extra.name })}
          {done.kind === "text" && done.text}
        </Snackbar>
      )}
    </>
  );
}

/** The tick that moves a row into the pantry: a square button, in the same place on every row. */
function BoughtButton({ label, onClick }: { readonly label: string; readonly onClick: () => void }) {
  return (
    <IconButton label={label} variant="tonal" onClick={onClick}>
      <Icon name="check" />
    </IconButton>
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
  readonly format: Format;
  /** Where the row's sheet opens (what was really bought, the price). */
  readonly href: string;
  readonly onBuy: (actual: ActualPurchase) => Promise<string | null>;
}

/**
 * A row of the list: the name opens its sheet; what to buy is the figure in front (packs when the food has them), the cost under it;
 * the tick registers the purchase exactly as the list proposes it, in one tap.
 */
function RowItem({ row, food, kitchen, format, href, onBuy }: RowProps) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const wishes = kitchen.openWishes.get(food.id) ?? [];
  const packs = row.purchase.packs;
  const why = row.covered.amount > 0 ? fill(t("shop.why"), { needed: format.quantity(row.needed), covered: format.quantity(row.covered) }) : fill(t("shop.whyNone"), { needed: format.quantity(row.needed) });

  return (
    <ListItem
      title={<Link to={href}>{food.name}</Link>}
      description={
        <>
          {packs !== null && <span>{format.quantity(row.purchase.quantity)}</span>}
          <span>{why}</span>
          {wishes.length > 0 && (
            <span>
              <Badge>{t("shop.manual")}</Badge>
            </span>
          )}
        </>
      }
      value={packs === null ? format.quantity(row.purchase.quantity) : `${format.number(packs)} ${format.unit("pack", packs)}`}
      valueNote={
        row.cost === null ? (
          t("shop.noPrice")
        ) : (
          <>
            {format.money(row.cost.money)}
            {row.cost.estimated && <ProvenanceBadge provenance="estimated" label={t("shop.estimated")} />}
          </>
        )
      }
      action={<BoughtButton label={fill(t("shop.boughtLabel"), { name: food.name })} onClick={() => void onBuy(proposedPurchase(row))} />}
    />
  );
}
