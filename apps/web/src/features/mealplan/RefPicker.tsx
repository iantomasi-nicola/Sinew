import { buildFoodIndex, searchFoods, searchRecipes, type Food, type PlanRef, type Quantity, type Recipe } from "@sinew/domain";
import { Chip, Field, QuantityField } from "@sinew/ui";
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "../../i18n/LocaleProvider";
import { unitsFor } from "../pantry/units";
import type { Controls } from "./controls";
import { parsePick } from "./library";
import { habitsOf, suggestedQuantity } from "./mealplan";
import { PackChips } from "./PackChips";
import styles from "./MealPlan.module.css";

export type Picked = { readonly kind: "food"; readonly food: Food } | { readonly kind: "recipe"; readonly recipe: Recipe };

/** What the picker holds: the thing chosen, and the reference it makes (`null` while the amount or the servings are not a valid number). */
export interface PickerState {
  readonly picked: Picked | null;
  readonly ref: PlanRef | null;
  /** A recipe taken as its ingredients (one portion) instead of as a recipe. Only when the picker offers it. */
  readonly asIngredients: boolean;
}

const SUGGESTIONS = 6;
/** How many hits are read before the favourites are picked out of them. */
const WIDE_SEARCH = 200;

/**
 * Search a food or a recipe (the domain's search, usual ones first) and choose how much of it. Shared by «add to the plan» and
 * «I ate something else»: one picker, so the two cannot drift apart. It only reports what was chosen; it writes nothing.
 */
export function RefPicker({ controls, onChange, ingredientsChoice = false }: { readonly controls: Controls; readonly onChange: (state: PickerState) => void; readonly ingredientsChoice?: boolean }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Picked | null>(() => {
    const chosen = parsePick(place.pick);
    if (chosen === null) return null;
    const food = chosen.kind === "food" ? data.foods.get(chosen.id) : undefined;
    const recipe = chosen.kind === "recipe" ? data.recipes.get(chosen.id) : undefined;
    return food !== undefined ? { kind: "food", food } : recipe !== undefined ? { kind: "recipe", recipe } : null;
  });
  const [quantity, setQuantity] = useState<Quantity | null>(() => (picked?.kind === "food" ? suggestedQuantity(picked.food, data.plan, data.log) : null));
  // A quantity set from outside the field (a whole or half pack): the field is read again from it.
  const [start, setStart] = useState<{ readonly quantity: Quantity; readonly turn: number } | null>(null);
  const [asIngredients, setAsIngredients] = useState(false);
  const [servings, setServings] = useState("1");
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const marks = data.marks;

  const index = useMemo(() => buildFoodIndex([...data.foods.values()]), [data.foods]);
  const habits = useMemo(() => habitsOf(data.plan, data.log), [data.plan, data.log]);
  // Favourites come first among the hits; «only favourites» keeps nothing else.
  const foodHits = useMemo(() => {
    const hits = searchFoods(index, query, { limit: onlyFavourites ? WIDE_SEARCH : SUGGESTIONS, habits }).hits;
    const fav = marks?.favouriteFoods;
    if (fav === undefined) return hits;
    return onlyFavourites ? hits.filter((h) => fav.has(h.food.id)).slice(0, SUGGESTIONS * 2) : [...hits.filter((h) => fav.has(h.food.id)), ...hits.filter((h) => !fav.has(h.food.id))];
  }, [index, query, habits, onlyFavourites, marks]);
  const recipeHits = useMemo(() => {
    const hits = searchRecipes([...data.recipes.values()], query, { limit: onlyFavourites ? WIDE_SEARCH : SUGGESTIONS, foodsById: data.foods }).hits;
    const fav = marks?.favouriteRecipes;
    if (fav === undefined) return hits;
    return onlyFavourites ? hits.filter((h) => fav.has(h.recipe.id)).slice(0, SUGGESTIONS * 2) : [...hits.filter((h) => fav.has(h.recipe.id)), ...hits.filter((h) => !fav.has(h.recipe.id))];
  }, [data.recipes, data.foods, query, onlyFavourites, marks]);
  const pickedKind = picked?.kind;
  const pickedId = picked === null ? null : picked.kind === "food" ? picked.food.id : picked.recipe.id;
  const pickedMark = pickedKind === undefined || pickedId === null ? null : pickedKind === "food" ? (marks?.favouriteFoods.has(pickedId) === true ? "favourite" : marks?.excludedFoods.has(pickedId) === true ? "excluded" : null) : marks?.favouriteRecipes.has(pickedId) === true ? "favourite" : marks?.excludedRecipes.has(pickedId) === true ? "excluded" : null;

  useEffect(() => {
    const count = Number(servings.replace(",", "."));
    let ref: PlanRef | null = null;
    if (picked?.kind === "food" && quantity !== null) ref = { kind: "food", foodId: picked.food.id, quantity };
    else if (picked?.kind === "recipe" && Number.isFinite(count) && count > 0) ref = { kind: "recipe", recipeId: picked.recipe.id, servings: count };
    onChange({ picked, ref, asIngredients: ingredientsChoice && picked?.kind === "recipe" && asIngredients });
  }, [picked, quantity, servings, asIngredients, ingredientsChoice, onChange]);

  return (
    <>
      <Field
        label={t("add.search")}
        type="search"
        value={query}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          setPicked(null);
        }}
      />
      <div className={styles["choices"]}>
        <Chip selected={onlyFavourites} onToggle={setOnlyFavourites}>
          {t("mark.only")}
        </Chip>
      </div>
      {foodHits.length === 0 && recipeHits.length === 0 && <p className={styles["muted"]}>{onlyFavourites ? t("mark.noneYet") : t("add.none")}</p>}
      <div className={styles["choices"]} role="group" aria-label={t("add.food")}>
        {foodHits.map((hit) => (
          <Chip
            key={hit.food.id}
            selected={picked?.kind === "food" && picked.food.id === hit.food.id}
            onToggle={(selected) => {
              setPicked(selected ? { kind: "food", food: hit.food } : null);
              setQuantity(suggestedQuantity(hit.food, data.plan, data.log));
            }}
          >
            {hit.food.name}
          </Chip>
        ))}
      </div>
      {recipeHits.length > 0 && (
        <div className={styles["choices"]} role="group" aria-label={t("add.recipe")}>
          {recipeHits.map((hit) => (
            <Chip key={hit.recipe.id} selected={picked?.kind === "recipe" && picked.recipe.id === hit.recipe.id} onToggle={(selected) => setPicked(selected ? { kind: "recipe", recipe: hit.recipe } : null)}>
              {hit.recipe.name}
            </Chip>
          ))}
        </div>
      )}
      {pickedKind !== undefined && pickedId !== null && (
        <div className={styles["choices"]} role="group" aria-label={t("mark.group")}>
          <Chip selected={pickedMark === "favourite"} onToggle={(on) => void controls.mark(pickedKind, pickedId, on ? "favourite" : null)}>
            {t("mark.favourite")}
          </Chip>
          <Chip selected={pickedMark === "excluded"} onToggle={(on) => void controls.mark(pickedKind, pickedId, on ? "excluded" : null)}>
            {t("mark.exclude")}
          </Chip>
        </div>
      )}
      {picked?.kind === "food" && (
        <QuantityField
          key={`${picked.food.id}:${start?.turn ?? 0}`}
          label={t("add.amount")}
          unitLabel={t("add.unit")}
          units={unitsFor(picked.food)}
          unitName={(u) => fmt.unit(u)}
          messages={{ negative: t("q.negative"), notANumber: t("q.notANumber"), incompatible: t("q.incompatible") }}
          decimalSeparator={locale === "it" ? "," : "."}
          defaultValue={start?.quantity ?? quantity ?? suggestedQuantity(picked.food, data.plan, data.log)}
          onChange={(value) => setQuantity(value)}
        />
      )}
      {picked?.kind === "food" && (
        <PackChips
          food={picked.food}
          format={format}
          current={quantity}
          onPick={(chosen) => {
            setQuantity(chosen);
            setStart((current) => ({ quantity: chosen, turn: (current?.turn ?? 0) + 1 }));
          }}
        />
      )}
      {ingredientsChoice && picked?.kind === "recipe" && (
        <div className={styles["choices"]}>
          <Chip selected={asIngredients} onToggle={setAsIngredients}>
            {t("add.asIngredients")}
          </Chip>
        </div>
      )}
      {picked?.kind === "recipe" && !(ingredientsChoice && asIngredients) && <Field label={t("add.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
    </>
  );
}
