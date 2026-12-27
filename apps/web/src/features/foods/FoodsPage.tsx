import { AISLES, FOOD_ROLES, mayCountFibreAsCarbs, mayCountFibreInOffCarbs, type Food } from "@sinew/domain";
import type { StoredRecord } from "@sinew/data";
import { buttonClassName, Chevron, Disclosure, EmptyState, List, ListBar, ListItem, PageHeader, QuietRow, Select, WindowedList } from "@sinew/ui";
import { memo, useDeferredValue, useMemo } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { useInPane, useListParams } from "./components/MasterDetail";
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
import { useRowAddKey } from "./lib/row-keys";
import { useTypedQuery } from "./lib/use-typed";
import { readFoods } from "./lib/records";
import { filterFoods, orderFoods, type FoodFilter, type Sort } from "./lib/search";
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
  const [params, setParams] = useListParams();
  const query = params.get("q") ?? "";
  const sort: Sort = params.get("sort") === "recent" ? "recent" : "name";
  const state = useCollection(runtime, "foods");
  useRowAddKey();
  const aisleParam = params.get("aisle") ?? "";
  const roleParam = params.get("role") ?? "";
  const filter: FoodFilter = {
    aisle: aisleParam === "none" || (AISLES as readonly string[]).includes(aisleParam) ? (aisleParam as FoodFilter["aisle"]) : "",
    role: roleParam === "none" || (FOOD_ROLES as readonly string[]).includes(roleParam) ? (roleParam as FoodFilter["role"]) : "",
  };

  const update = (next: { q?: string; sort?: Sort; aisle?: string; role?: string }): void => {
    const merged = new URLSearchParams(params);
    for (const key of ["aisle", "role"] as const) {
      const value = next[key];
      if (value === "") merged.delete(key);
      else if (value !== undefined) merged.set(key, value);
    }
    if (next.q === "") merged.delete("q");
    else if (next.q !== undefined) merged.set("q", next.q);
    if (next.sort === "name") merged.delete("sort");
    else if (next.sort !== undefined) merged.set("sort", next.sort);
    setParams(merged);
  };

  return (
    <PhotoScope runtime={runtime}>
      <FlashBar runtime={runtime} />
      <CollectionGate state={state}>
        {(records) => <FoodList records={records} query={query} sort={sort} filter={filter} locale={locale} onQuery={(q) => update({ q })} onSort={(s) => update({ sort: s })} onFilter={(next) => update(next)} />}
      </CollectionGate>
    </PhotoScope>
  );
}

function FoodList({ records, query, sort, filter, locale, onQuery, onSort, onFilter }: { readonly records: readonly StoredRecord[]; readonly query: string; readonly sort: Sort; readonly filter: FoodFilter; readonly locale: string; readonly onQuery: (q: string) => void; readonly onSort: (s: Sort) => void; readonly onFilter: (next: { aisle?: string; role?: string }) => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  const inPane = useInPane();
  // Reading 5 000 records through Zod happens when the records change, not on every key.
  const loaded = useMemo(() => readFoods(records), [records]);
  // The field answers at once (its own state); the list follows when the thread is free, and the address is written without blocking.
  const [text, typed] = useTypedQuery(query, onQuery);
  const wanted = useDeferredValue(text);
  const ordered = useMemo(() => orderFoods(loaded, wanted, sort, locale), [loaded, wanted, sort, locale]);
  const shown = useMemo(() => filterFoods(ordered, filter), [ordered, filter]);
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
        filters={{
          label: t("foods.filter"),
          children: (
            <>
              <Select fit aria-label={t("foods.filterAisle")} value={filter.aisle} onChange={(event) => onFilter({ aisle: event.target.value })}>
                <option value="">{t("foods.filterAisleAny")}</option>
                {AISLES.map((aisle) => (
                  <option key={aisle} value={aisle}>
                    {t(`aisle.${aisle}`)}
                  </option>
                ))}
                <option value="none">{t("foods.filterNone")}</option>
              </Select>
              <Select fit aria-label={t("foods.filterRole")} value={filter.role} onChange={(event) => onFilter({ role: event.target.value })}>
                <option value="">{t("foods.filterRoleAny")}</option>
                {FOOD_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {t(`role.${role}`)}
                  </option>
                ))}
                <option value="none">{t("foods.filterNone")}</option>
              </Select>
            </>
          ),
        }}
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
          <WindowedList wide={!inPane} items={shown} itemKey={(food) => food.id} resetKey={`${wanted}|${sort}|${filter.aisle}|${filter.role}`} moreLabel={(n) => t("foods.more").replace("{n}", String(n))}>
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
      title={<NavLink to={`/foods/${food.id}`}>{food.name}</NavLink>}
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
