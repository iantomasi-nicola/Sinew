import { mayCountFibreAsCarbs, mayCountFibreInOffCarbs, type Food } from "@sinew/domain";
import type { StoredRecord } from "@sinew/data";
import { buttonClassName, Chevron, Disclosure, EmptyState, List, ListBar, ListItem, PageHeader, QuietRow, WindowedList } from "@sinew/ui";
import { memo, startTransition, useDeferredValue, useMemo, useRef, useState } from "react";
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
import { nutritionLine, pluralOf } from "./lib/numbers";
import { readFoods } from "./lib/records";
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

  return (
    <PhotoScope runtime={runtime}>
      <FlashBar runtime={runtime} />
      <CollectionGate state={state}>
        {(records) => <FoodList records={records} query={query} sort={sort} locale={locale} onQuery={(q) => update({ q })} onSort={(s) => update({ sort: s })} />}
      </CollectionGate>
    </PhotoScope>
  );
}

function FoodList({ records, query, sort, locale, onQuery, onSort }: { readonly records: readonly StoredRecord[]; readonly query: string; readonly sort: Sort; readonly locale: string; readonly onQuery: (q: string) => void; readonly onSort: (s: Sort) => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  // Reading 5 000 records through Zod happens when the records change, not on every key.
  const loaded = useMemo(() => readFoods(records), [records]);
  // The field answers at once (its own state); the list follows when the thread is free, and the address is written without blocking.
  const [text, setText] = useState(query);
  const written = useRef(query);
  if (query !== written.current) {
    written.current = query;
    setText(query);
  }
  const typed = (next: string): void => {
    setText(next);
    written.current = next;
    startTransition(() => onQuery(next));
  };
  const wanted = useDeferredValue(text);
  const shown = useMemo(() => orderFoods(loaded, wanted, sort, locale), [loaded, wanted, sort, locale]);
  const off = wanted.trim() === "" ? "/foods/off" : `/foods/off?q=${encodeURIComponent(wanted.trim())}`;
  const photos = useCatalog(PHOTO_MESSAGES);
  const toReread = useMemo(() => loaded.items.filter((food) => mayCountFibreAsCarbs(food) || mayCountFibreInOffCarbs(food, loaded.touched.get(food.id) ?? Number.POSITIVE_INFINITY)).length, [loaded]);
  const hasOffPhoto = useMemo(() => shown.some((food) => food.photo?.source === "open-food-facts"), [shown]);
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
        search={{ label: t("foods.search"), name: "q", value: text, onChange: typed }}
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
          <WindowedList wide items={shown} itemKey={(food) => food.id} resetKey={`${wanted}|${sort}`} moreLabel={(n) => t("foods.more").replace("{n}", String(n))}>
            {(food) => <FoodRow food={food} locale={locale} />}
          </WindowedList>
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

const FoodRow = memo(FoodRowView);
function FoodRowView({ food, locale }: { readonly food: Food; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const navigate = useNavigate();
  return (
    <ListItem
      {...swipeOf("food.toMeal")}
      onSwipeAway={() => void navigate(addToPlanHref({ kind: "food", id: food.id }))}
      leading={<FoodThumb photo={food.photo} />}
      title={<Link to={`/foods/${food.id}`}>{food.name}</Link>}
      {...(food.nutriScore === null ? {} : { value: <FoodNutriBadge food={food} /> })}
      description={
        <>
          {food.brand !== null && <span>{food.brand}</span>}
          <span className={styles["numbers"]}>{food.basis === "ml" ? `${nutritionLine(food.per100, locale, "?")} · ${t("basis.ml")}` : nutritionLine(food.per100, locale, "?")}</span>
        </>
      }
      {...(food.confirmed ? {} : { valueNote: <span className={styles["tag"]}>{t("foods.unverified")}</span> })}
      action={<Chevron />}
    />
  );
}
