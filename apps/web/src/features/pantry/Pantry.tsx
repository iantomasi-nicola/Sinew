import { Badge, Chip, EmptyState, ErrorState, Field, List, ListItem, PageHeader, Skeleton, Split, VisuallyHidden } from "@sinew/ui";
import { useId, useState } from "react";
import { Link } from "react-router";
import { Chevron } from "../../components/Chevron";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "./format";
import { DEFAULT_DAYS, endsOn, type FoodState } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { Problems } from "./Problems";
import { useKitchen } from "./useKitchen";
import { FILTERS, loadView, matchesFilter, saveView, SORTS, sortStates, type View } from "./view";

/** `/pantry` — what is at home, per food, with what the plan reserves and what is missing. */
export function Pantry() {
  return <WithRuntime>{(runtime) => <PantryScreen runtime={runtime} />}</WithRuntime>;
}

const isZero = (q: { readonly amount: number } | null): boolean => q === null || q.amount === 0;

/** Foods with something to say: stock, a debt to the ledger, or a plan that touches them. */
const hasStory = (s: FoodState): boolean => s.available.amount > 0 || s.unaccounted.amount > 0 || !isZero(s.reserved) || !isZero(s.toBuy);

function PantryScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PANTRY_MESSAGES);
  const format = useFormat();
  const state = useKitchen(runtime, DEFAULT_DAYS);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>(loadView);
  const sortId = useId();
  const choose = (next: View): void => {
    setView(next);
    saveView(next);
  };

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { kitchen } = state;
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
      <List>
        {shown.map((s) => (
          <ListItem
            key={s.food.id}
            title={<Link to={`/pantry/${s.food.id}`}>{s.food.name}</Link>}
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
        ))}
      </List>
    );

  return (
    <>
      <PageHeader title={t("pantry.title")} subtitle={fill(t("pantry.lead"), { days: String(DEFAULT_DAYS) })} />
      <Split
        asideStart
        aside={
          <>
            <Field label={t("pantry.search")} hint={t("pantry.searchHint")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            <div className={styles["view"]}>
              <div className={styles["chips"]} role="group" aria-label={t("pantry.filter")}>
                {FILTERS.map((x) => (
                  <Chip key={x} selected={view.filter === x} onToggle={(selected) => choose({ ...view, filter: selected ? x : null })}>
                    {t(`pantry.filter.${x}`)}
                  </Chip>
                ))}
              </div>
              <label htmlFor={sortId} className={styles["sort"]}>
                <VisuallyHidden>{t("pantry.sort")}</VisuallyHidden>
                <select id={sortId} className={styles["select"]} value={view.sort} onChange={(event) => choose({ ...view, sort: SORTS.find((x) => x === event.target.value) ?? view.sort })}>
                  {SORTS.map((x) => (
                    <option key={x} value={x}>
                      {t(`pantry.sort.${x}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Problems problems={kitchen.problems} foods={kitchen.foods} />
          </>
        }
      >
        {list}
      </Split>
    </>
  );
}
