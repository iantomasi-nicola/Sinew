import { buttonClassName, EmptyState, ErrorState, PageHeader } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useLocation } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { CollectionGate } from "./components/controls";
import { emptyRecipeForm, formFromRecipe } from "./lib/recipe-form";
import { formFromSeed, readRecipeSeed } from "./lib/recipe-seed";
import { copyRecipeForm } from "./lib/recipe-tools";
import { readFoods, readPrices, readRecipes, together } from "./lib/records";
import { FOODS_MESSAGES } from "./messages";
import { RecipeEditor } from "./RecipeEditor";

/** `/recipes/new` (`id` is `null`) and `/recipes/:id`. */
export function RecipeEditPage({ id, embedded = false }: { readonly id: string | null; readonly embedded?: boolean }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      {!embedded && <PageHeader back={<BackLink to="/recipes">{t("nav.recipes")}</BackLink>} title={id === null ? t("recipe.titleNew") : t("recipe.title")} />}
      <WithRuntime>{(runtime) => <RecipeEditLoader runtime={runtime} id={id} />}</WithRuntime>
    </>
  );
}

function RecipeEditLoader({ runtime, id }: { readonly runtime: AppRuntime; readonly id: string | null }) {
  const t = useCatalog(FOODS_MESSAGES);
  const location = useLocation();
  const recipesState = useCollection(runtime, "recipes");
  const foodsState = useCollection(runtime, "foods");
  const pricesState = useCollection(runtime, "food_prices");
  const routeKey = `${location.pathname}${location.search}`;
  const prices = useMemo(() => readPrices(pricesState), [pricesState]);

  return (
    <CollectionGate state={together(recipesState, foodsState, pricesState)}>
      {() => {
        const recipes = readRecipes(recipesState.status === "ready" ? recipesState.records : []);
        const foods = readFoods(foodsState.status === "ready" ? foodsState.records : []);
        const recipe = id === null ? undefined : recipes.items.find((r) => r.id === id);
        if (id !== null && recipe === undefined) {
          const broken = recipes.unreadable.find((u) => u.id === id);
          return broken === undefined ? (
            <EmptyState
              title={t("recipe.notFoundTitle")}
              action={
                <Link to="/recipes" className={buttonClassName("tonal")}>
                  {t("edit.back")}
                </Link>
              }
            >
              {t("edit.notFoundBody")}
            </EmptyState>
          ) : (
            <ErrorState title={t("edit.unreadableTitle")} action={
                <Link to="/recipes" className={buttonClassName("tonal")}>
                  {t("edit.back")}
                </Link>
              }>
              {broken.reason}
            </ErrorState>
          );
        }
        // `/recipes/new?from=<id>`: a copy of a saved recipe, nothing is written until it is saved.
        const copyOf = id === null ? new URLSearchParams(location.search).get("from") : null;
        const source = copyOf === null ? undefined : recipes.items.find((r) => r.id === copyOf);
        if (copyOf !== null && source === undefined) {
          return (
            <EmptyState
              title={t("recipe.notFoundTitle")}
              action={
                <Link to="/recipes" className={buttonClassName("tonal")}>
                  {t("edit.back")}
                </Link>
              }
            >
              {t("recipe.copyOfGone")}
            </EmptyState>
          );
        }
        const newRowId = (): string => runtime.data.ctx.newId();
        // `/recipes/new` with a seed in the navigation state (a meal of the plan): its foods are the first ingredients.
        const seed = id === null && copyOf === null ? readRecipeSeed(location.state) : null;
        const baseline =
          source !== undefined
            ? copyRecipeForm(formFromRecipe(source, newRowId), t("recipe.copySuffix"), newRowId)
            : seed !== null
              ? formFromSeed(seed, new Set(foods.items.map((f) => f.id)), newRowId)
              : recipe === undefined
                ? emptyRecipeForm()
                : formFromRecipe(recipe, newRowId);
        return <RecipeEditor key={routeKey} runtime={runtime} id={id} baseline={baseline} foods={foods.items} prices={prices} recipes={recipes.items} routeKey={routeKey} />;
      }}
    </CollectionGate>
  );
}
