import { mayCountFibreAsCarbs, mayCountFibreInOffCarbs, type Food } from "@sinew/domain";
import { buttonClassName, Chevron, Disclosure, EmptyState, List, ListBar, ListItem, PageHeader, QuietRow } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useCollection } from "../../data/useCollection";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Icon } from "../../icons/Icon";
import { addToPlanHref } from "../gestures/links";
import { swipeOf } from "../gestures/swipeOf";
import { GestureHint } from "../gestures/Hint";
import { CollectionGate } from "./components/controls";
import { FlashBar } from "./components/FlashBar";
import styles from "./Foods.module.css";
import { kcalFigure, macrosLine, pluralOf } from "./lib/numbers";
import { readFoods, type Loaded } from "./lib/records";
import { orderFoods, type Sort } from "./lib/search";
import { FOODS_MESSAGES } from "./messages";
import { FoodNutriBadge } from "./photo/FoodNutriBadge";
import { FoodThumb } from "./photo/FoodThumb";
import { PHOTO_MESSAGES } from "./photo/messages";
import { PhotoCloudNotice } from "./photo/PhotoCloudNotice";
import { PhotoScope } from "./photo/PhotoScope";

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
  const toReread = loaded.items.filter((food) => mayCountFibreAsCarbs(food) || mayCountFibreInOffCarbs(food, loaded.touched.get(food.id) ?? Number.POSITIVE_INFINITY)).length;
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
      <PhotoCloudNotice />
      {toReread > 0 && (
        <QuietRow>
          <Link to="/foods/usda">{t(`foods.reread.${pluralOf(toReread, locale)}`).replace("{n}", String(toReread))}</Link>
        </QuietRow>
      )}
      <ListBar
        search={{ label: t("foods.search"), name: "q", value: query, onChange: onQuery }}
        status={t(`foods.count.${pluralOf(shown.length, locale)}`).replace("{n}", String(shown.length))}
        sort={{
          label: t("foods.sort"),
          value: sort,
          options: [
            { value: "name", label: t("foods.sortName") },
            { value: "recent", label: t("foods.sortRecent") },
          ],
          onChange: (value) => onSort(value === "recent" ? "recent" : "name"),
        }}
      />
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
        <>
          <List wide>
            {shown.map((food) => (
              <FoodRow key={food.id} food={food} locale={locale} />
            ))}
          </List>
          <GestureHint />
          {/* The list is the library; what is not in it is one row away, with what was typed. */}
          <List>
            <ListItem leading={<Icon name="search" />} title={<Link to={off}>{t("foods.searchOff")}</Link>} action={<Chevron />} />
          </List>
        </>
      )}
      {hasOffPhoto && <p className={styles["attribution"]}>{photos("photo.off")}</p>}
    </>
  );
}

function FoodRow({ food, locale }: { readonly food: Food; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const navigate = useNavigate();
  return (
    <ListItem
      {...swipeOf("food.toMeal")}
      onSwipeAway={() => void navigate(addToPlanHref({ kind: "food", id: food.id }))}
      leading={<FoodThumb photo={food.photo} />}
      title={<Link to={`/foods/${food.id}`}>{food.name}</Link>}
      value={kcalFigure(food.per100, locale, "?")}
      description={
        <>
          {food.brand !== null && <span>{food.brand}</span>}
          <span className={styles["numbers"]}>{food.basis === "ml" ? `${macrosLine(food.per100, locale, "?")} · ${t("basis.ml")}` : macrosLine(food.per100, locale, "?")}</span>
        </>
      }
      {...(food.nutriScore === null && food.confirmed ? {} : { valueNote: <>{food.nutriScore !== null && <FoodNutriBadge food={food} />}{!food.confirmed && <span className={styles["tag"]}>{t("foods.unverified")}</span>}</> })}
      action={<Chevron />}
    />
  );
}
