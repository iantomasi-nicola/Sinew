import { buttonClassName, EmptyState, ErrorState, PageHeader } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { CollectionGate } from "./components/controls";
import { FoodEditor } from "./FoodEditor";
import { z } from "zod";
import { readApplied } from "./capture/nav";
import { emptyForm, FoodDraftSchema, formFromFood, NOTHING_KEPT } from "./lib/food-form";
import { readFoods, readPrices, readRecipes, together } from "./lib/records";
import { FOODS_MESSAGES } from "./messages";

const SeedStateSchema = z.object({ draft: FoodDraftSchema });

/** `/foods/new` (`id` is `null`) and `/foods/:id`: the same screen, empty or filled with the stored food. */
export function FoodEditPage({ id }: { readonly id: string | null }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/foods">{t("nav.foods")}</BackLink>} title={id === null ? t("edit.titleNew") : t("edit.title")} />
      <WithRuntime>{(runtime) => <FoodEditLoader runtime={runtime} id={id} />}</WithRuntime>
    </>
  );
}

function FoodEditLoader({ runtime, id }: { readonly runtime: AppRuntime; readonly id: string | null }) {
  const t = useCatalog(FOODS_MESSAGES);
  const location = useLocation();
  const [params] = useSearchParams();
  const foodsState = useCollection(runtime, "foods");
  const pricesState = useCollection(runtime, "food_prices");
  const recipesState = useCollection(runtime, "recipes");
  const routeKey = `${location.pathname}${location.search}`;
  const barcode = params.get("barcode") ?? "";
  const seeded = SeedStateSchema.safeParse(location.state);
  const seed = seeded.success ? seeded.data.draft : null;
  const applied = readApplied(location.state);
  const prices = useMemo(() => readPrices(pricesState), [pricesState]);

  return (
    <CollectionGate state={together(foodsState, pricesState)}>
      {(records) => {
        const foods = readFoods(records);
        const food = id === null ? undefined : foods.items.find((f) => f.id === id);
        if (id !== null && food === undefined) {
          const broken = foods.unreadable.find((u) => u.id === id);
          return broken === undefined ? (
            <EmptyState
              title={t("edit.notFoundTitle")}
              action={
                <Link to="/foods" className={buttonClassName("tonal")}>
                  {t("edit.back")}
                </Link>
              }
            >
              {t("edit.notFoundBody")}
            </EmptyState>
          ) : (
            <ErrorState title={t("edit.unreadableTitle")} action={
                <Link to="/foods" className={buttonClassName("tonal")}>
                  {t("edit.back")}
                </Link>
              }>
              {broken.reason}
            </ErrorState>
          );
        }
        const price = food === undefined ? undefined : prices.get(food.id);
        const baseline = food === undefined ? { ...emptyForm(), barcode } : formFromFood(food, price);
        const recipesUsing = food === undefined || recipesState.status !== "ready" ? 0 : readRecipes(recipesState.records).items.filter((r) => r.ingredients.some((i) => i.foodId === food.id)).length;
        return <FoodEditor key={routeKey} runtime={runtime} id={id} baseline={baseline} existingPrice={price} kept={food === undefined ? NOTHING_KEPT : { nutriScore: food.nutriScore, photo: food.photo }} foods={foods.items} recipesUsing={recipesUsing} routeKey={routeKey} seed={seed} applied={applied} />;
      }}
    </CollectionGate>
  );
}
