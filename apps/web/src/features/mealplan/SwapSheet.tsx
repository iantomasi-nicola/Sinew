import { equivalentsFor, planItemNutrients, type PlanRef } from "@sinew/domain";
import { Button, Callout, List, ListItem, Sheet } from "@sinew/ui";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { fromPantry } from "./fill";
import { buildDay, setRef } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * «Replace with…» (SNW-1460): foods or recipes of the same role with about the same energy and macros as the entry, the ones in the
 * pantry first and then the favourites. One tap replaces the entry, in one undoable step; the sheet leaves so the «Annulla» of the
 * snackbar is within reach. The matching is the domain's `equivalentsFor`, the same roles and steps the filling uses.
 */
export function SwapSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place, today } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const item = data.plan.find((i) => i.id === place.item);
  const marks = data.marks;
  const swaps = useMemo(
    () =>
      item === undefined
        ? []
        : equivalentsFor(item, {
            foods: data.foods,
            recipes: data.recipes,
            inPantry: fromPantry(data, today),
            ...(marks === undefined ? {} : { favouriteFoods: marks.favouriteFoods, favouriteRecipes: marks.favouriteRecipes, excludedFoods: marks.excludedFoods, excludedRecipes: marks.excludedRecipes }),
          }),
    [item, data, marks, today],
  );
  const back = controls.href({ sheet: "item", item: place.item });
  const close = (): void => void navigate(controls.closeHref);
  if (item === undefined) {
    return (
      <Sheet title={t("swap.title")} closeLabel={t("mp.close")} onClose={close}>
        <p className={styles["muted"]}>{t("item.missing")}</p>
      </Sheet>
    );
  }
  const nameOf = (ref: PlanRef): string => (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : ref.kind === "recipe" ? data.recipes.get(ref.recipeId)?.name : undefined) ?? t("mp.unknownFood");
  const name = format.entryName(nameOf(item.ref), item.ref);
  const eaten = buildDay(item.day, data, controls.targets).slots.flatMap((s) => s.lines).find((l) => l.item.id === item.id)?.eaten === true;
  const kcalOf = (ref: PlanRef): string => {
    const n = planItemNutrients({ ...item, ref }, data.foods, data.recipes);
    return n.ok && n.value.kcal !== null ? `${fmt.number(Math.round(n.value.kcal))} kcal` : "–";
  };

  const replace = async (ref: PlanRef): Promise<void> => {
    const to = nameOf(ref);
    const done = await controls.perform({ kind: "swap", name }, (items) => setRef(items, item.id, ref), fill(t("swap.done"), { name, to }));
    if (done) close();
  };

  return (
    <Sheet title={fill(t("swap.heading"), { name })} subtitle={`${format.meal({ day: item.day, slot: item.slot }, true)} · ${format.quantity(item.ref)} · ${kcalOf(item.ref)}`} closeLabel={t("mp.close")} onClose={() => void navigate(back, { replace: true })}>
      <p className={styles["muted"]}>{t("swap.lead")}</p>
      {eaten && <Callout>{t("swap.eaten")}</Callout>}
      {!eaten && swaps.length === 0 && <Callout>{t("swap.none")}</Callout>}
      {!eaten && swaps.length > 0 && (
        <List label={t("swap.list")}>
          {swaps.map((swap) => {
            const notes = [swap.inPantry ? t("swap.inPantry") : null, swap.favourite ? t("mark.favourite") : null].filter((n) => n !== null);
            return (
              <ListItem
                key={swap.ref.kind === "food" ? swap.ref.foodId : swap.ref.kind === "recipe" ? swap.ref.recipeId : "free"}
                title={nameOf(swap.ref)}
                description={[format.quantity(swap.ref), kcalOf(swap.ref), ...notes].join(" · ")}
                action={
                  <Button variant="tonal" onClick={() => void replace(swap.ref)}>
                    {t("swap.replace")}
                  </Button>
                }
              />
            );
          })}
        </List>
      )}
    </Sheet>
  );
}
