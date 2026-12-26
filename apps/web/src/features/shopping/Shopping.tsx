import { nextDueDay, type Aisle, type ExtraItem, type Food, type ShoppingRow } from "@sinew/domain";
import { Badge, Button, buttonClassName, Card, Disclosure, EmptyState, ErrorState, IconButton, List, ListItem, Metric, PageHeader, ProvenanceBadge, QuietRow, Section, SegmentedControl, Skeleton, Split } from "@sinew/ui";
import { swipeOf } from "../gestures/swipeOf";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import { Icon } from "../../icons/Icon";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat, type Format } from "../pantry/format";
import { DEFAULT_DAYS, type Kitchen, type KitchenData } from "../pantry/kitchen";
import { Problems } from "../pantry/Problems";
import { useKitchen } from "../pantry/useKitchen";
import { proposedPurchase, type ActualPurchase } from "./purchase";
import { listAsText, shareText } from "./share";
import { AddSheet } from "./AddSheet";
import { useAisleOrder } from "./aisle-order";
import { ExtraSheet } from "./ExtraSheet";
import { supplementExtraIdFor } from "./actions";
import { useLowSupplements } from "./useLowSupplements";
import { SHOPPING_MESSAGES } from "./messages";
import { boughtTodayOf } from "./bought";
import { RowSheet } from "./RowSheet";
import { usualPurchases } from "./usual";
import { SubstituteSheet } from "./SubstituteSheet";
import { FoodNutriBadge } from "../foods/photo/FoodNutriBadge";
import { scopeOf } from "./substitute";
import { ShoppingSnackbar, useShoppingActions } from "./useShoppingActions";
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

function ShoppingScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useFormat();
  const [params] = useSearchParams();
  const state = useKitchen(runtime, horizonFrom(params.get("days")));
  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  return <ShoppingView runtime={runtime} kitchen={state.kitchen} data={state.data} />;
}

function ShoppingView({ runtime, kitchen, data }: { readonly runtime: AppRuntime; readonly kitchen: Kitchen; readonly data: KitchenData }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const days = horizonFrom(params.get("days"));
  const actions = useShoppingActions(runtime, kitchen, data);
  const { say, buy, undoPurchase, buyExtraItem, undoExtra, substitute } = actions;
  const sheet = params.get("sheet");
  const sheetFood = params.get("food");
  /** The address of this list with the given sheet open (or none): the days stay, every sheet is a place of its own. */
  const href = (change: { readonly sheet?: "add" | "row" | "replace" | "extra"; readonly food?: string } = {}): string => {
    const next = new URLSearchParams();
    if (days !== DEFAULT_DAYS) next.set("days", String(days));
    if (change.sheet !== undefined) next.set("sheet", change.sheet);
    if (change.food !== undefined) next.set(change.sheet === "extra" ? "extra" : "food", change.food);
    const query = next.toString();
    return `/shopping${query === "" ? "" : `?${query}`}`;
  };
  const close = (): void => void navigate(href());
  const ctx = runtime.data.ctx;
  /** Supplements about to run out that are not yet an extra of the list (the derived id makes «already added» exact). */
  const lowSupplements = useLowSupplements(runtime).filter(({ supplement }) => !data.extras.some((e) => e.id === supplementExtraIdFor(supplement.id)));

  // Rows by aisle, in the fixed order of the supermarket; foods without one come last.
  const groups = new Map<Aisle | null, { readonly row: ShoppingRow; readonly food: Food }[]>();
  for (const row of kitchen.list.rows) {
    const food = kitchen.foods.get(row.foodId);
    if (food === undefined) continue;
    groups.set(food.aisle, [...(groups.get(food.aisle) ?? []), { row, food }]);
  }
  const [aisleOrder] = useAisleOrder();
  const order: (Aisle | null)[] = [...aisleOrder, null];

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

  const openRow = sheet === "row" || sheet === "replace" ? kitchen.list.rows.find((r) => r.foodId === sheetFood) : undefined;
  const openFood = openRow === undefined ? undefined : kitchen.foods.get(openRow.foodId);
  const replaceScope =
    sheet === "replace" && openFood !== undefined
      ? scopeOf({ foodId: openFood.id, wishes: kitchen.openWishes.get(openFood.id) ?? [], plan: data.plan, recipes: data.recipes, log: data.log, today: kitchen.today, until: kitchen.until })
      : undefined;
  const boughtToday = boughtTodayOf(data.movements, kitchen);
  /** «Ogni 14 giorni · ultimo acquisto 3 nov»: what a repeating or already bought extra says about itself. */
  const extraNote = (extra: ExtraItem): string | null => {
    const last = kitchen.extraLast.get(extra.id);
    const parts = [
      ...(extra.repeatEveryDays === undefined ? [] : [fill(t("shop.extraEvery"), { days: String(extra.repeatEveryDays) })]),
      ...(last === undefined ? [] : [fill(t("shop.extraLast"), { day: format.day(last.day) })]),
    ];
    return parts.length === 0 ? null : parts.join(" · ");
  };
  const openExtra = sheet === "extra" ? data.extras.find((e) => e.id === params.get("extra")) : undefined;
  /** The extras that were bought before today and are not due: they wait, with the day they come back (when they repeat). */
  const dueIds = new Set([...kitchen.extras.map((e) => e.id), ...kitchen.extrasBoughtToday.map(({ extra }) => extra.id)]);
  const waiting = data.extras
    .filter((e) => !dueIds.has(e.id) && kitchen.extraLast.has(e.id))
    .map((extra) => ({ extra, back: nextDueDay(extra, kitchen.extraLast.get(extra.id)?.day) }))
    .sort((a, b) => a.extra.name.localeCompare(b.extra.name));
  const boughtCount = boughtToday.length + kitchen.extrasBoughtToday.length;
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
        <>
          <Link className={buttonClassName("filled")} to="/shopping/store">
            {t("shop.store")}
          </Link>
          <Button variant="tonal" onClick={() => void share()}>
            {t("shop.share")}
          </Button>
        </>
      )}
      <QuietRow>
        <Link to="/meals/spending">{t("shop.spending")}</Link>
      </QuietRow>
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
      <Split tablet aside={summary}>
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
                  <RowItem key={row.foodId} row={row} food={food} kitchen={kitchen} format={format} href={href({ sheet: "row", food: food.id })} onBuy={(actual) => buy(row, food, actual)} onRemove={() => void actions.removeFromList(food, kitchen.openWishes.get(food.id) ?? [])} />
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
                    title={<Link to={href({ sheet: "extra", food: extra.id })}>{extra.name}</Link>}
                    {...(extraNote(extra) === null ? {} : { description: extraNote(extra) })}
                    value={extra.expectedPrice === undefined ? undefined : format.money(extra.expectedPrice)}
                    {...(extra.expectedPrice === undefined ? { valueNote: t("shop.noPrice") } : {})}
                    onSwipeAway={() => void buyExtraItem(extra)}
                    {...swipeOf("shop.buy")}
                    action={<BoughtButton label={fill(t("shop.extraLabel"), { name: extra.name })} onClick={() => void buyExtraItem(extra)} />}
                  />
                ))}
            </List>
          </Section>
        )}

        {lowSupplements.length > 0 && (
          <Section title={t("shop.supp")} meta={format.number(lowSupplements.length)}>
            <List label={t("shop.supp")}>
              {lowSupplements.map(({ supplement, days }) => (
                <ListItem
                  key={supplement.id}
                  title={supplement.name}
                  description={days === 0 ? t("shop.suppEmpty") : days === 1 ? t("shop.suppLowOne") : fill(t("shop.suppLow"), { days: String(days) })}
                  action={
                    <Button variant="tonal" aria-label={fill(t("shop.suppLabel"), { name: supplement.name })} onClick={() => void actions.addSupplement(supplement)}>
                      {t("shop.suppAdd")}
                    </Button>
                  }
                />
              ))}
            </List>
          </Section>
        )}

        {waiting.length > 0 && (
          <Disclosure title={fill(t("shop.extraWaiting"), { count: String(waiting.length) })}>
            <List>
              {waiting.map(({ extra, back }) => (
                <ListItem
                  key={extra.id}
                  title={<Link to={href({ sheet: "extra", food: extra.id })}>{extra.name}</Link>}
                  description={back === null ? t("shop.extraNoRepeat") : fill(t("shop.extraBack"), { day: format.day(back) })}
                  value={extra.expectedPrice === undefined ? undefined : format.money(extra.expectedPrice)}
                />
              ))}
            </List>
          </Disclosure>
        )}

        {boughtCount > 0 && (
          <Disclosure title={fill(t("shop.today"), { count: String(boughtCount) })}>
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
              {kitchen.extrasBoughtToday.map(({ extra }) => (
                <ListItem
                  key={extra.id}
                  title={extra.name}
                  description={t("shop.extras")}
                  action={
                    <Button variant="text" aria-label={fill(t("shop.undoLabel"), { name: extra.name })} onClick={() => void undoExtra(extra, undefined)}>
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

      {sheet === "add" && <AddSheet ctx={ctx} foods={kitchen.foods} today={kitchen.today} usual={usualPurchases(data.movements, kitchen.foods)} onDone={(text) => say(text)} onClose={close} />}
      {sheet === "extra" && openExtra !== undefined && <ExtraSheet key={openExtra.id} ctx={ctx} extra={openExtra} onDone={(text) => say(text)} onClose={close} />}
      {sheet === "replace" && openRow !== undefined && openFood !== undefined && replaceScope !== undefined && (
        <SubstituteSheet
          key={openRow.foodId}
          food={openFood}
          kitchen={kitchen}
          scope={replaceScope}
          returnTo={href({ sheet: "replace", food: openFood.id })}
          pickId={params.get("pick")}
          onClose={close}
          onApply={(to, withPlan) => substitute(openFood, to, replaceScope, withPlan)}
        />
      )}
      {sheet === "row" && openRow !== undefined && openFood !== undefined && (
        <RowSheet
          key={openRow.foodId}
          ctx={ctx}
          food={openFood}
          row={openRow}
          price={kitchen.prices.get(openFood.id)}
          today={kitchen.today}
          wishes={kitchen.openWishes.get(openFood.id) ?? []}
          onClose={close}
          replaceHref={href({ sheet: "replace", food: openFood.id })}
          onBuy={(actual) => buy(openRow, openFood, actual)}
          onRemoved={() => say(t("shop.removedManual"))}
        />
      )}

      <ShoppingSnackbar actions={actions} />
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

interface RowProps {
  readonly row: ShoppingRow;
  readonly food: Food;
  readonly kitchen: Kitchen;
  readonly format: Format;
  /** Where the row's sheet opens (what was really bought, the price). */
  readonly href: string;
  readonly onBuy: (actual: ActualPurchase) => Promise<string | null>;
  /** Delete: take the row off the list (only what was added by hand; a row of the plan says where it comes off). */
  readonly onRemove: () => void;
}

/**
 * A row of the list: the name opens its sheet; what to buy is the figure in front (packs when the food has them), the cost under it;
 * the tick registers the purchase exactly as the list proposes it, in one tap.
 */
function RowItem({ row, food, kitchen, format, href, onBuy, onRemove }: RowProps) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const wishes = kitchen.openWishes.get(food.id) ?? [];
  const packs = row.purchase.packs;
  const why = row.covered.amount > 0 ? fill(t("shop.why"), { needed: format.quantity(row.needed), covered: format.quantity(row.covered) }) : fill(t("shop.whyNone"), { needed: format.quantity(row.needed) });

  return (
    <ListItem
      onSwipeAway={() => void onBuy(proposedPurchase(row))}
      {...swipeOf("shop.buy")}
      title={
        <>
          <Link
            to={href}
            onKeyDown={(event) => {
              if (event.repeat) return;
              // Space ticks the row (the same purchase as the tick button); Delete (Backspace on a Mac) takes it off the list.
              if (event.key === " ") {
                event.preventDefault();
                void onBuy(proposedPurchase(row));
              } else if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                onRemove();
              }
            }}
          >
            {food.name}
          </Link>
          <FoodNutriBadge food={food} />
          {wishes.length > 0 && <Badge>{t("shop.manual")}</Badge>}
        </>
      }
      description={packs === null ? why : `${format.quantity(row.purchase.quantity)} · ${why}`}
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
