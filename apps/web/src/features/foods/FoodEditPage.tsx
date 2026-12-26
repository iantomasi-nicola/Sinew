import { buttonClassName, EmptyState, ErrorState, PageHeader } from "@sinew/ui";
import { useMemo, useState } from "react";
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
import { SeedChoice } from "./components/SeedChoice";
import { clearDraft, readDraft } from "./lib/draft";
import { emptyForm, FoodDraftSchema, formFromFood, NOTHING_KEPT, sameForm } from "./lib/food-form";
import { readFoods, readPrices, readRecipes, together } from "./lib/records";
import { FOODS_MESSAGES } from "./messages";

const SeedStateSchema = z.object({ draft: FoodDraftSchema });

/** `/foods/new` (`id` is `null`) and `/foods/:id`: the same screen, empty or filled with the stored food. */
export function FoodEditPage({ id, embedded = false }: { readonly id: string | null; readonly embedded?: boolean }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <>
      {!embedded && <PageHeader back={<BackLink to="/foods">{t("nav.foods")}</BackLink>} title={id === null ? t("edit.titleNew") : t("edit.title")} />}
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
  // A seed (a description, an import) meets a draft already kept for this address: the person chooses which one goes on (SNW-682).
  const [seedChoice, setSeedChoice] = useState<"new" | "draft" | null>(null);
  const kept = useMemo(() => (seed === null ? null : readDraft(routeKey, FoodDraftSchema)), [seed, routeKey]);
  const clash = seed !== null && kept !== null && !sameForm(kept.form, seed.form);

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
        if (clash && seedChoice === null) {
          return (
            <SeedChoice
              onUseNew={() => {
                clearDraft(routeKey);
                setSeedChoice("new");
              }}
              onKeepDraft={() => setSeedChoice("draft")}
            />
          );
        }
        return <FoodEditor key={routeKey} runtime={runtime} id={id} baseline={baseline} existingPrice={price} kept={food === undefined ? NOTHING_KEPT : { nutriScore: food.nutriScore, photo: food.photo }} foods={foods.items} recipesUsing={recipesUsing} routeKey={routeKey} seed={seedChoice === "draft" ? null : seed} applied={applied} />;
      }}
    </CollectionGate>
  );
}
