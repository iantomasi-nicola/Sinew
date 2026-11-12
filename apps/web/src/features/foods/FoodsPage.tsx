import type { Food } from "@sinew/domain";
import { buttonClassName, Disclosure, EmptyState, Field, List, ListItem, PageHeader, SegmentedControl } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { useCollection } from "../../data/useCollection";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Icon } from "../../icons/Icon";
import { Chevron } from "../../components/Chevron";
import { CollectionGate } from "./components/controls";
import { FlashBar } from "./components/FlashBar";
import styles from "./Foods.module.css";
import { nutritionLine, pluralOf } from "./lib/numbers";
import { readFoods, type Loaded } from "./lib/records";
import { orderFoods, type Sort } from "./lib/search";
import { FOODS_MESSAGES } from "./messages";
import { FoodNutriBadge } from "./photo/FoodNutriBadge";
import { FoodThumb } from "./photo/FoodThumb";
import { PHOTO_MESSAGES } from "./photo/messages";
import { PhotoScope, usePhotoStatus } from "./photo/PhotoScope";

export function FoodsPage() {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <PageHeader
        title={t("foods.title")}
        action={
          <>
            <Link to="/foods/photo" className={buttonClassName("tonal")} aria-label={t("foods.photo")} title={t("foods.photo")}>
              <Icon name="camera" />
            </Link>
            <Link to="/foods/new" className={buttonClassName("filled")}>
              {t("foods.add")}
            </Link>
          </>
        }
      />
      <WithRuntime>{(runtime) => <FoodsBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function FoodsBody({ runtime }: { readonly runtime: AppRuntime }) {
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
    <PhotoScope runtime={runtime}>
      <FlashBar runtime={runtime} />
      <CollectionGate state={state}>
        {(records) => {
          const loaded = readFoods(records);
          return <FoodList loaded={loaded} query={query} sort={sort} locale={locale} off={off} onQuery={(q) => update({ q })} onSort={(s) => update({ sort: s })} />;
        }}
      </CollectionGate>
    </PhotoScope>
  );
}

function FoodList({ loaded, query, sort, locale, off, onQuery, onSort }: { readonly loaded: Loaded<Food>; readonly query: string; readonly sort: Sort; readonly locale: string; readonly off: string; readonly onQuery: (q: string) => void; readonly onSort: (s: Sort) => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  const shown = useMemo(() => orderFoods(loaded, query, sort, locale), [loaded, query, sort, locale]);
  const photos = useCatalog(PHOTO_MESSAGES);
  const status = usePhotoStatus();
  const hasOffPhoto = shown.some((food) => food.photo?.source === "open-food-facts");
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
            <Link to={off} className={buttonClassName("tonal")}>
              {t("foods.searchOff")}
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
      {status.pending > 0 && status.signedIn && (
        <p className={styles["notice"]} role="status">
          <span className={styles["noticeText"]}>{photos("photo.pending").replace("{n}", String(status.pending))}</span>
        </p>
      )}
      {status.rejected.length > 0 && (
        <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <span className={styles["noticeText"]}>{photos("photo.rejected")}</span>
        </p>
      )}
      <Field
        label={t("foods.search")}
        type="search"
        name="q"
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        action={
          <Link to={off} className={buttonClassName("tonal")}>
            {t("foods.searchOff")}
          </Link>
        }
      />
      <div className={styles["spread"]}>
        <p className={styles["lead"]} role="status">
          {t(`foods.count.${pluralOf(shown.length, locale)}`).replace("{n}", String(shown.length))}
        </p>
        <SegmentedControl
          label={t("foods.sort")}
          value={sort}
          options={[
            { value: "name", label: t("foods.sortName") },
            { value: "recent", label: t("foods.sortRecent") },
          ]}
          onChange={onSort}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState
          title={t("foods.noMatchTitle")}
          action={
            <Link to={off} className={buttonClassName("tonal")}>
              {t("foods.searchOff")}
            </Link>
          }
        >
          {t("foods.noMatchBody")}
        </EmptyState>
      ) : (
        <List>
          {shown.map((food) => (
            <FoodRow key={food.id} food={food} locale={locale} />
          ))}
        </List>
      )}
      {hasOffPhoto && <p className={styles["attribution"]}>{photos("photo.off")}</p>}
    </>
  );
}

function FoodRow({ food, locale }: { readonly food: Food; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <ListItem
      leading={<FoodThumb photo={food.photo} />}
      title={<Link to={`/foods/${food.id}`}>{food.name}</Link>}
      {...(food.nutriScore === null ? {} : { value: <FoodNutriBadge food={food} /> })}
      description={
        <>
          {food.brand !== null && <span>{food.brand}</span>}
          <span className={styles["numbers"]}>{nutritionLine(food.per100, locale, "?")}</span>
        </>
      }
      {...(food.confirmed ? (food.basis === "ml" ? { valueNote: t("basis.ml") } : {}) : { valueNote: <span className={styles["tag"]}>{t("foods.unverified")}</span> })}
      action={<Chevron />}
    />
  );
}
