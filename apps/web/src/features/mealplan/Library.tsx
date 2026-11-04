import { buildFoodIndex, searchFoods, searchRecipes } from "@sinew/domain";
import { Field } from "@sinew/ui";
import { useMemo, useState, type DragEvent } from "react";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { LIBRARY_TYPE, pickText, type Pick } from "./library";
import { habitsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { QuietLink } from "./QuietLink";

const FOODS = 12;
const RECIPES = 8;

/**
 * The foods and recipes beside the week, to carry into a meal. Dragging is the quick way on a screen with a pointer; the «+» of each
 * row opens the add sheet with that choice already made, which needs no dragging (phone, keyboard, assistive tools).
 */
export function Library({ controls, onDragging }: { readonly controls: Controls; readonly onDragging: (active: boolean) => void }) {
  const { format, data, place } = controls;
  const { t } = format;
  const [query, setQuery] = useState("");
  const index = useMemo(() => buildFoodIndex([...data.foods.values()]), [data.foods]);
  const habits = useMemo(() => habitsOf(data.plan, data.log), [data.plan, data.log]);
  const foods = useMemo(() => searchFoods(index, query, { limit: FOODS, habits }).hits.map((h) => h.food), [index, query, habits]);
  const recipes = useMemo(() => searchRecipes([...data.recipes.values()], query, { limit: RECIPES, foodsById: data.foods }).hits.map((h) => h.recipe), [data.recipes, data.foods, query]);

  const row = (pick: Pick, name: string) => {
    const label = fill(t("lib.add"), { name });
    return (
      <li
        key={pickText(pick)}
        className={styles["libRow"]}
        draggable
        onDragStart={(event: DragEvent) => {
          event.dataTransfer.setData(LIBRARY_TYPE, pickText(pick));
          event.dataTransfer.effectAllowed = "copy";
          onDragging(true);
        }}
        onDragEnd={() => onDragging(false)}
      >
        <span className={styles["libName"]}>{name}</span>
        <QuietLink icon="plus" label={label} to={controls.href({ sheet: "add", pick: pickText(pick), slot: place.slot })} />
      </li>
    );
  };

  return (
    <aside className={styles["library"]} aria-label={t("lib.title")}>
      <h2 className={styles["libTitle"]}>{t("lib.title")}</h2>
      <Field label={t("lib.search")} type="search" value={query} autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
      <p className={styles["muted"]}>{t("lib.hint")}</p>
      {foods.length === 0 && recipes.length === 0 && <p className={styles["muted"]}>{t("add.none")}</p>}
      {foods.length > 0 && (
        <ul className={styles["libList"]} aria-label={t("add.food")}>
          {foods.map((food) => row({ kind: "food", id: food.id }, food.name))}
        </ul>
      )}
      {recipes.length > 0 && (
        <ul className={styles["libList"]} aria-label={t("add.recipe")}>
          {recipes.map((recipe) => row({ kind: "recipe", id: recipe.id }, recipe.name))}
        </ul>
      )}
    </aside>
  );
}
