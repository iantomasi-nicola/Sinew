import { DateField, Badge, Button, Chevron, Chip, Disclosure, EmptyState, ErrorState, ListBar, ListItem, PageHeader, Skeleton, Snackbar, WindowedList } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useState } from "react";
import { daysBetween, isIsoDate, type StockMovement, type UseFirst } from "@sinew/domain";
import { Link, useSearchParams } from "react-router";
import { FoodNutriBadge } from "../foods/photo/FoodNutriBadge";
import { swipeOf } from "../gestures/swipeOf";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { discardExpiring, finishStock, undoMovement } from "./actions";
import { Expiring } from "./Expiring";
import { fill, useFormat } from "./format";
import { DEFAULT_DAYS, endsOn, type FoodState } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { Problems } from "./Problems";
import { useKitchen, useToday } from "./useKitchen";
import { FILTERS, loadView, matchesFilter, saveView, SORTS, sortStates, type View } from "./view";

/** `/pantry` — what is at home, per food, with what the plan reserves and what is missing. */
export function Pantry() {
  return <WithRuntime>{(runtime) => <PantryScreen runtime={runtime} />}</WithRuntime>;
}

/** A year ahead is the longest projection: the plan does not reach farther than that in any useful way. */
const MAX_DAYS = 366;

const isZero = (q: { readonly amount: number } | null): boolean => q === null || q.amount === 0;

/** Foods with something to say: stock, a debt to the ledger, or a plan that touches them. */
const hasStory = (s: FoodState): boolean => s.available.amount > 0 || s.unaccounted.amount > 0 || !isZero(s.reserved) || !isZero(s.toBuy);

function PantryScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PANTRY_MESSAGES);
  const format = useFormat();
  const [params, setParams] = useSearchParams();
  const today = useToday(runtime);
  const dateFormat = useDateFieldFormat();
  /** The day the stock is projected to (`?on=`): the window of the plan reaches it. Anything but a later day is the usual week. */
  const on = params.get("on");
  const target = on !== null && isIsoDate(on) && on > today ? on : null;
  const days = target === null ? DEFAULT_DAYS : Math.min(MAX_DAYS, daysBetween(today, target) + 1);
  const state = useKitchen(runtime, days);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>(loadView);
  const [done, setDone] = useState<{ readonly text: string; readonly error?: boolean; readonly undo?: StockMovement } | null>(null);
  const choose = (next: View): void => {
    setView(next);
    saveView(next);
  };

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { kitchen, data } = state;
  const ctx = runtime.data.ctx;
  /** Swipe: what is at home is finished. One correction in the ledger, taken back by «Annulla» (a reversal), never a silent edit. */
  const finish = async (s: FoodState): Promise<void> => {
    const written = await finishStock(ctx, s.food, s.available, kitchen.today);
    setDone(written.ok ? { text: fill(t("pantry.finished"), { name: s.food.name }), undo: written.value } : { text: fill(t("pantry.finishFailed"), { reason: written.error }), error: true });
  };
  const discard = async (advice: UseFirst): Promise<void> => {
    const written = await discardExpiring(ctx, advice, kitchen.today);
    const name = kitchen.foods.get(advice.foodId)?.name ?? advice.foodId;
    setDone(written.ok ? { text: fill(t("expiry.discarded"), { name }), undo: written.value } : { text: t("expiry.discardFailed"), error: true });
  };
  const undoFinish = async (movement: StockMovement): Promise<void> => {
    const undone = await undoMovement(ctx, data.movements, movement, kitchen.today);
    setDone(undone.ok ? { text: t("history.undoDone") } : { text: fill(t("history.undoFailed"), { reason: undone.error }), error: true });
  };
  const text = search.trim().toLocaleLowerCase();
  const shown = sortStates(
    kitchen.states.filter((s) => (text === "" ? hasStory(s) : `${s.food.name} ${s.food.brand ?? ""}`.toLocaleLowerCase().includes(text)) && matchesFilter(s, view.filter)),
    view.sort,
  );

  /** What is known about a food besides how much is at home, in one quiet line: its brand, what the plan holds back, when it runs out. */
  const summaryOf = (s: FoodState): string =>
    [
      s.food.brand,
      s.reserved !== null && s.reserved.amount > 0 ? `${t("pantry.reserved")}: ${format.quantity(s.reserved)}` : null,
      endsOn(s) !== null ? fill(t("pantry.endsOn"), { day: format.day(endsOn(s) ?? "") }) : null,
    ]
      .filter((part) => part !== null)
      .join(" · ");

  const list =
    kitchen.states.length === 0 ? (
      <EmptyState title={t("pantry.noFoods")}>{t("pantry.noFoodsBody")}</EmptyState>
    ) : shown.length === 0 ? (
      text === "" && view.filter === null ? (
        <EmptyState title={t("pantry.empty")}>{t("pantry.emptyBody")}</EmptyState>
      ) : text === "" ? (
        <p className={styles["note"]}>{t("pantry.noFilterMatch")}</p>
      ) : (
        <p className={styles["note"]}>{fill(t("pantry.noMatch"), { text: search.trim() })}</p>
      )
    ) : (
      <WindowedList wide items={shown} itemKey={(s) => s.food.id} resetKey={`${text}|${view.filter ?? ""}|${view.sort}`} moreLabel={(n) => fill(t("pantry.more"), { n: String(n) })}>
        {(s) => (
          <ListItem
            {...(s.available.amount > 0 ? { onSwipeAway: () => void finish(s), ...swipeOf("pantry.finish") } : {})}
            title={
              <>
                <Link
                  to={`/pantry/${s.food.id}`}
                  onKeyDown={(event) => {
                    // Delete (Backspace on a Mac) = «finished», the same correction as the swipe, taken back by «Annulla». A held key never repeats it.
                    if ((event.key === "Delete" || event.key === "Backspace") && !event.repeat && s.available.amount > 0) {
                      event.preventDefault();
                      void finish(s);
                    }
                  }}
                >
                  {s.food.name}
                </Link>
                <FoodNutriBadge food={s.food} />
              </>
            }
            description={
              <>
                {summaryOf(s) !== "" && <span>{summaryOf(s)}</span>}
                {((s.toBuy !== null && s.toBuy.amount > 0) || s.unaccounted.amount > 0) && (
                  <span className={styles["flags"]}>
                    {s.toBuy !== null && s.toBuy.amount > 0 && (
                      <Badge tone="accent">
                        {t("pantry.toBuy")}: {format.quantity(s.toBuy)}
                      </Badge>
                    )}
                    {s.unaccounted.amount > 0 && (
                      <Badge>
                        {t("pantry.unaccounted")}: {format.quantity(s.unaccounted)}
                      </Badge>
                    )}
                  </span>
                )}
              </>
            }
            value={format.quantity(s.available)}
            action={<Chevron />}
          />
        )}
      </WindowedList>
    );

  return (
    <>
      <PageHeader title={t("pantry.title")} />
      <ListBar
        search={{ label: t("pantry.search"), value: search, onChange: setSearch }}
        filters={{
          label: t("pantry.filter"),
          children: FILTERS.map((x) => (
            <Chip key={x} selected={view.filter === x} onToggle={(selected) => choose({ ...view, filter: selected ? x : null })}>
              {t(`pantry.filter.${x}`)}
            </Chip>
          )),
        }}
        status={t("pantry.searchHint")}
        sort={{ label: t("pantry.sort"), value: view.sort, options: SORTS.map((x) => ({ value: x, label: t(`pantry.sort.${x}`) })), onChange: (value) => choose({ ...view, sort: SORTS.find((x) => x === value) ?? view.sort }) }}
      />
      <Disclosure title={t("pantry.onTitle")} {...(target === null ? {} : { meta: format.day(target), open: true })}>
        <p className={styles["note"]}>{fill(t("pantry.lead"), { days: String(days) })}</p>
        <div className={styles["horizon"]}>
          <DateField
            label={t("pantry.on")}
            format={dateFormat}
            today={kitchen.today}
            min={kitchen.today}
            value={target ?? ""}
            onChange={(on) => setParams(on === "" ? {} : { on }, { replace: true })}
          />
          {target !== null && (
            <Button variant="text" onClick={() => setParams({}, { replace: true })}>
              {fill(t("pantry.onReset"), { days: String(DEFAULT_DAYS) })}
            </Button>
          )}
        </div>
      </Disclosure>
      <Expiring advice={kitchen.useFirst} names={new Map([...kitchen.foods].map(([id, f]) => [id, f.name]))} today={kitchen.today} onDiscard={(a) => void discard(a)} />
      {list}
      <Problems problems={kitchen.problems} foods={kitchen.foods} />
      {done !== null && <FinishSnackbar done={done} label={t("history.undo")} onUndo={(movement) => void undoFinish(movement)} />}
    </>
  );
}

/** What just happened to a food, with «Annulla» when it can be taken back. */
function FinishSnackbar({ done, label, onUndo }: { readonly done: { readonly text: string; readonly error?: boolean; readonly undo?: StockMovement }; readonly label: string; readonly onUndo: (movement: StockMovement) => void }) {
  const { undo } = done;
  return (
    <Snackbar
      error={done.error === true}
      {...(undo === undefined
        ? {}
        : {
            action: (
              <Button variant="text" onClick={() => onUndo(undo)}>
                {label}
              </Button>
            ),
          })}
    >
      {done.text}
    </Snackbar>
  );
}
