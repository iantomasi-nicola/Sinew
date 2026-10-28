import { EmptyState, ErrorState, Field, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "./format";
import { DEFAULT_DAYS, type FoodState } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { Problems } from "./Problems";
import { useKitchen } from "./useKitchen";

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

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { kitchen } = state;
  const text = search.trim().toLocaleLowerCase();
  const shown = [...kitchen.states]
    .filter((s) => (text === "" ? hasStory(s) : `${s.food.name} ${s.food.brand ?? ""}`.toLocaleLowerCase().includes(text)))
    .sort((a, b) => a.food.name.localeCompare(b.food.name));

  return (
    <>
      <h1 className={styles["title"]}>{t("pantry.title")}</h1>
      <p className={styles["lead"]}>{fill(t("pantry.lead"), { days: String(DEFAULT_DAYS) })}</p>
      <Field label={t("pantry.search")} hint={t("pantry.searchHint")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      {kitchen.states.length === 0 ? (
        <EmptyState title={t("pantry.noFoods")}>{t("pantry.noFoodsBody")}</EmptyState>
      ) : shown.length === 0 ? (
        text === "" ? (
          <EmptyState title={t("pantry.empty")}>{t("pantry.emptyBody")}</EmptyState>
        ) : (
          <p className={styles["lead"]}>{fill(t("pantry.noMatch"), { text: search.trim() })}</p>
        )
      ) : (
        <ul className={styles["list"]}>
          {shown.map((s) => (
            <li key={s.food.id}>
              <Link className={styles["row"]} to={`/pantry/${s.food.id}`}>
                <span className={styles["name"]}>
                  {s.food.name}
                  {s.food.brand !== null && <span className={styles["brand"]}>{s.food.brand}</span>}
                </span>
                <span className={styles["stock"]}>{format.quantity(s.available)}</span>
                <span className={styles["detail"]}>
                  {s.reserved !== null && s.reserved.amount > 0 && (
                    <span>
                      {t("pantry.reserved")}: {format.quantity(s.reserved)}
                    </span>
                  )}
                  {s.toBuy !== null && s.toBuy.amount > 0 && (
                    <span>
                      {t("pantry.toBuy")}: {format.quantity(s.toBuy)}
                    </span>
                  )}
                  {s.unaccounted.amount > 0 && (
                    <span className={styles["warn"]}>
                      {t("pantry.unaccounted")}: {format.quantity(s.unaccounted)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Problems problems={kitchen.problems} foods={kitchen.foods} />
    </>
  );
}
