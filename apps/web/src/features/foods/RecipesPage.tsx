import type { Food, Recipe } from "@sinew/domain";
import { buttonClassName, Disclosure, EmptyState, Field, List, ListItem, PageHeader } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Chevron } from "../../components/Chevron";
import { CollectionGate, SelectField } from "./components/controls";
import { FlashBar } from "./components/FlashBar";
import styles from "./Foods.module.css";
import { formatAmount, pluralOf } from "./lib/numbers";
import { readFoods, readRecipes, together, type Loaded } from "./lib/records";
import { arrangeRecipes, energyOf, RECIPE_FILTERS, RECIPE_ORDERS, type RecipeFilter, type RecipeOrder } from "./lib/recipe-tools";
import { FOODS_MESSAGES } from "./messages";

export function RecipesPage() {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <PageHeader
        title={t("recipes.title")}
        action={
          <>
            <Link to="/recipes/import" className={buttonClassName("tonal")}>
              {t("recipes.import")}
            </Link>
            <Link to="/recipes/new" className={buttonClassName("filled")}>
              {t("recipes.new")}
            </Link>
          </>
        }
      />
      <WithRuntime>{(runtime) => <RecipesBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function RecipesBody({ runtime }: { readonly runtime: AppRuntime }) {
  const { locale } = useLocale();
  const recipesState = useCollection(runtime, "recipes");
  const foodsState = useCollection(runtime, "foods");
  return (
    <>
      <FlashBar runtime={runtime} />
      <CollectionGate state={together(recipesState, foodsState)}>
        {() => {
          const recipes = readRecipes(recipesState.status === "ready" ? recipesState.records : []);
          const foods = readFoods(foodsState.status === "ready" ? foodsState.records : []);
          return <RecipeList recipes={recipes} foods={new Map(foods.items.map((f) => [f.id, f]))} locale={locale} />;
        }}
      </CollectionGate>
    </>
  );
}

function RecipeList({ recipes, foods, locale }: { readonly recipes: Loaded<Recipe>; readonly foods: ReadonlyMap<string, Food>; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<RecipeOrder>("name");
  const [filter, setFilter] = useState<RecipeFilter>("all");
  const shown = arrangeRecipes(recipes.items, foods, recipes.touched, { query, order, filter, locale });

  const warning = recipes.unreadable.length > 0 && (
    <>
      <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
        <span className={styles["noticeText"]}>{t("recipes.unreadable").replace("{n}", String(recipes.unreadable.length))}</span>
      </p>
      <Disclosure title={t("foods.unreadableDetails")}>
        <ul className={styles["plainList"]}>
          {recipes.unreadable.map((u) => (
            <li key={u.id}>
              <code>{u.id}</code>: {u.reason}
            </li>
          ))}
        </ul>
      </Disclosure>
    </>
  );

  if (recipes.items.length === 0) {
    return (
      <>
        {warning}
        <EmptyState title={t("recipes.emptyTitle")}>
          {t("recipes.emptyBody")}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {warning}
      <Field label={t("recipes.search")} type="search" name="q" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      <Disclosure title={t("recipes.arrange")} meta={order === "name" && filter === "all" ? undefined : t("recipes.arrange.on")}>
        <SelectField label={t("recipes.order")} value={order} options={RECIPE_ORDERS.map((value) => ({ value, label: t(`recipes.order.${value}`) }))} onChange={(value) => setOrder(value as RecipeOrder)} />
        <SelectField label={t("recipes.filter")} value={filter} options={RECIPE_FILTERS.map((value) => ({ value, label: t(`recipes.filter.${value}`) }))} onChange={(value) => setFilter(value as RecipeFilter)} />
      </Disclosure>
      <p className={styles["lead"]} role="status">
        {t(`recipes.count.${pluralOf(shown.length, locale)}`).replace("{n}", String(shown.length))}
      </p>
      {shown.length === 0 ? (
        <EmptyState title={t("foods.noMatchTitle")}>{t("recipes.noMatchBody")}</EmptyState>
      ) : (
        <List>
          {shown.map((recipe) => (
            <ListItem
              key={recipe.id}
              title={<Link to={`/recipes/${recipe.id}`}>{recipe.name}</Link>}
              description={t("recipes.meta").replace("{servings}", String(recipe.servings)).replace("{ingredients}", String(recipe.ingredients.length))}
              value={kcalPerServing(recipe, foods, locale, t("totals.unavailable"))}
              action={<Chevron />}
            />
          ))}
        </List>
      )}
    </>
  );
}

/** Energy of one portion; a lower bound when some ingredient has no energy value, «n.d.» when nothing is known. */
function kcalPerServing(recipe: Recipe, foods: ReadonlyMap<string, Food>, locale: string, unavailable: string): string {
  const { kcal, partial } = energyOf(recipe, foods);
  return kcal === null ? unavailable : `${partial ? "≥ " : ""}${formatAmount(kcal, locale, 0)} kcal`;
}
