import { recipeNutrients, normalizeName, type Food, type Recipe } from "@sinew/domain";
import { EmptyState, Field } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { Disclosure } from "../../components/Disclosure";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { CollectionGate, SectionNav } from "./components/controls";
import { FlashBar } from "./components/FlashBar";
import styles from "./Foods.module.css";
import { formatAmount, pluralOf } from "./lib/numbers";
import { readFoods, readRecipes, together, type Loaded } from "./lib/records";
import { FOODS_MESSAGES } from "./messages";

export function RecipesPage() {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <h1 className={styles["title"]}>{t("recipes.title")}</h1>
      <SectionNav />
      <WithRuntime>{(runtime) => <RecipesBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function RecipesBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const recipesState = useCollection(runtime, "recipes");
  const foodsState = useCollection(runtime, "foods");
  return (
    <>
      <FlashBar runtime={runtime} />
      <div className={styles["row"]}>
        <Link to="/recipes/new" className={styles["linkButton"]}>
          {t("recipes.new")}
        </Link>
      </div>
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
  const words = normalizeName(query).split(" ").filter((w) => w !== "");
  const shown = recipes.items
    .filter((r) => words.every((w) => normalizeName(r.name).includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base", numeric: true }));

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
        <EmptyState
          title={t("recipes.emptyTitle")}
          action={
            <Link to="/recipes/new" className={styles["linkButton"]}>
              {t("recipes.new")}
            </Link>
          }
        >
          {t("recipes.emptyBody")}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {warning}
      <Field label={t("recipes.search")} type="search" name="q" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      <p className={styles["lead"]} role="status">
        {t(`recipes.count.${pluralOf(shown.length, locale)}`).replace("{n}", String(shown.length))}
      </p>
      {shown.length === 0 ? (
        <EmptyState title={t("foods.noMatchTitle")}>{t("recipes.noMatchBody")}</EmptyState>
      ) : (
        <ul className={styles["list"]}>
          {shown.map((recipe) => (
            <li key={recipe.id}>
              <Link to={`/recipes/${recipe.id}`} className={styles["item"]}>
                <span className={styles["itemName"]}>{recipe.name}</span>
                <span className={styles["itemMeta"]}>
                  {t("recipes.meta").replace("{servings}", String(recipe.servings)).replace("{ingredients}", String(recipe.ingredients.length))}
                </span>
                <span className={styles["itemSide"]}>{kcalPerServing(recipe, foods, locale, t("totals.unavailable"))}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Energy of one portion; a lower bound when some ingredient has no energy value, «n.d.» when nothing is known. */
function kcalPerServing(recipe: Recipe, foods: ReadonlyMap<string, Food>, locale: string, unavailable: string): string {
  const made = recipeNutrients(recipe, foods);
  if (!made.ok || made.value.perServing.kcal.coverage <= 0) return unavailable;
  const kcal = made.value.perServing.kcal;
  const missing = recipe.ingredients.some((i) => foods.get(i.foodId)?.per100.kcal === null);
  return `${missing || kcal.coverage < 1 ? "≥ " : ""}${formatAmount(kcal.total, locale, 0)} kcal`;
}
