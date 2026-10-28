import type { Food } from "@sinew/domain";
import { Chip, EmptyState, Field } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Disclosure } from "../../components/Disclosure";
import { useCollection } from "../../data/useCollection";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { CollectionGate, SectionNav } from "./components/controls";
import { FlashBar } from "./components/FlashBar";
import styles from "./Foods.module.css";
import { nutritionLine, pluralOf } from "./lib/numbers";
import { readFoods, type Loaded } from "./lib/records";
import { orderFoods, type Sort } from "./lib/search";
import { FOODS_MESSAGES } from "./messages";

export function FoodsPage() {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <h1 className={styles["title"]}>{t("foods.title")}</h1>
      <SectionNav />
      <WithRuntime>{(runtime) => <FoodsBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function FoodsBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const sort: Sort = params.get("sort") === "recent" ? "recent" : "name";
  const state = useCollection(runtime, "foods");

  const update = (next: { q?: string; sort?: Sort }): void => {
    const merged = new URLSearchParams(params);
    if (next.q === "") merged.delete("q");
    else if (next.q !== undefined) merged.set("q", next.q);
    if (next.sort === "name") merged.delete("sort");
    else if (next.sort !== undefined) merged.set("sort", next.sort);
    setParams(merged, { replace: true });
  };

  const off = query.trim() === "" ? "/foods/off" : `/foods/off?q=${encodeURIComponent(query.trim())}`;
  return (
    <>
      <FlashBar runtime={runtime} />
      <div className={styles["row"]}>
        <Link to="/foods/new" className={styles["linkButton"]}>
          {t("foods.new")}
        </Link>
        <Link to={off} className={`${styles["linkButton"]} ${styles["linkTonal"]}`}>
          {t("foods.searchOff")}
        </Link>
      </div>
      <CollectionGate state={state}>
        {(records) => {
          const loaded = readFoods(records);
          return <FoodList loaded={loaded} query={query} sort={sort} locale={locale} off={off} onQuery={(q) => update({ q })} onSort={(s) => update({ sort: s })} />;
        }}
      </CollectionGate>
    </>
  );
}

function FoodList({ loaded, query, sort, locale, off, onQuery, onSort }: { readonly loaded: Loaded<Food>; readonly query: string; readonly sort: Sort; readonly locale: string; readonly off: string; readonly onQuery: (q: string) => void; readonly onSort: (s: Sort) => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  const shown = useMemo(() => orderFoods(loaded, query, sort, locale), [loaded, query, sort, locale]);
  const warning = loaded.unreadable.length > 0 && (
    <>
      <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
        <span className={styles["noticeText"]}>{t("foods.unreadable").replace("{n}", String(loaded.unreadable.length))}</span>
      </p>
      <Disclosure title={t("foods.unreadableDetails")}>
        <ul className={styles["plainList"]}>
          {loaded.unreadable.map((u) => (
            <li key={u.id}>
              <code>{u.id}</code>: {u.reason}
            </li>
          ))}
        </ul>
      </Disclosure>
    </>
  );

  if (loaded.items.length === 0) {
    return (
      <>
        {warning}
        <EmptyState
          title={t("foods.emptyTitle")}
          action={
            <Link to="/foods/new" className={styles["linkButton"]}>
              {t("foods.new")}
            </Link>
          }
        >
          {t("foods.emptyBody")}
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {warning}
      <Field
        label={t("foods.search")}
        type="search"
        name="q"
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
      <div className={styles["spread"]}>
        <p className={styles["lead"]} role="status">
          {t(`foods.count.${pluralOf(shown.length, locale)}`).replace("{n}", String(shown.length))}
        </p>
        <div className={styles["row"]} role="group" aria-label={t("foods.sort")}>
          <Chip selected={sort === "name"} onToggle={() => onSort("name")}>
            {t("foods.sortName")}
          </Chip>
          <Chip selected={sort === "recent"} onToggle={() => onSort("recent")}>
            {t("foods.sortRecent")}
          </Chip>
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          title={t("foods.noMatchTitle")}
          action={
            <Link to={off} className={`${styles["linkButton"]} ${styles["linkTonal"]}`}>
              {t("foods.searchOff")}
            </Link>
          }
        >
          {t("foods.noMatchBody")}
        </EmptyState>
      ) : (
        <ul className={styles["list"]}>
          {shown.map((food) => (
            <li key={food.id}>
              <FoodRow food={food} locale={locale} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FoodRow({ food, locale }: { readonly food: Food; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <Link to={`/foods/${food.id}`} className={styles["item"]}>
      <span className={styles["itemName"]}>
        {food.name}
        {food.brand !== null && <span className={styles["lead"]}> · {food.brand}</span>}
      </span>
      <span className={styles["itemMeta"]}>{nutritionLine(food.per100, locale, "?")}</span>
      <span className={styles["itemSide"]}>
        {food.confirmed ? (food.basis === "ml" ? t("basis.ml") : null) : <span className={styles["tag"]}>{t("foods.unverified")}</span>}
      </span>
    </Link>
  );
}
