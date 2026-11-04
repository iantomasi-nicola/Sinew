import { buildFoodIndex, isIsoDate, searchFoods, searchRecipes, type Food, type IsoDate, type Quantity, type Recipe } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, QuantityField } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import type { Controls } from "./controls";
import { addRefs } from "./clipboard";
import { parsePick, refsOfPick } from "./library";
import { addItem, habitsOf, slotsOf, suggestedQuantity } from "./mealplan";
import { PackChips } from "./PackChips";
import styles from "./MealPlan.module.css";
import { CloseLink } from "./CloseLink";

type Picked = { readonly kind: "food"; readonly food: Food } | { readonly kind: "recipe"; readonly recipe: Recipe };

const SUGGESTIONS = 6;

/** Search a food or a recipe (the domain's search, usual ones first), choose how much, and add it to a meal of the day. */
export function AddSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Picked | null>(() => {
    const chosen = parsePick(place.pick);
    if (chosen === null) return null;
    const food = chosen.kind === "food" ? data.foods.get(chosen.id) : undefined;
    const recipe = chosen.kind === "recipe" ? data.recipes.get(chosen.id) : undefined;
    return food !== undefined ? { kind: "food", food } : recipe !== undefined ? { kind: "recipe", recipe } : null;
  });
  const [quantity, setQuantity] = useState<Quantity | null>(() => (picked?.kind === "food" ? suggestedQuantity(picked.food, data.plan) : null));
  // A quantity set from outside the field (a whole or half pack): the field is read again from it.
  const [start, setStart] = useState<{ readonly quantity: Quantity; readonly turn: number } | null>(null);
  const [asIngredients, setAsIngredients] = useState(false);
  const [day, setDay] = useState<IsoDate>(place.date);
  const [servings, setServings] = useState("1");
  const [slot, setSlot] = useState(place.slot ?? "lunch");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const index = useMemo(() => buildFoodIndex([...data.foods.values()]), [data.foods]);
  const habits = useMemo(() => habitsOf(data.plan, data.log), [data.plan, data.log]);
  const foodHits = useMemo(() => searchFoods(index, query, { limit: SUGGESTIONS, habits }).hits, [index, query, habits]);
  const recipeHits = useMemo(() => searchRecipes([...data.recipes.values()], query, { limit: SUGGESTIONS, foodsById: data.foods }).hits, [data.recipes, data.foods, query]);
  const slots = slotsOf(data.plan);

  const add = async (): Promise<void> => {
    let ref;
    let name;
    if (picked?.kind === "recipe" && asIngredients) {
      const refs = refsOfPick({ kind: "recipe", id: picked.recipe.id }, data);
      if (!refs.ok) {
        setError(t("add.need"));
        return;
      }
      const label = picked.recipe.name;
      const ids = refs.value.map(() => controls.newId());
      setSaving(true);
      const done = await controls.perform({ kind: "add", name: label }, (items) => addRefs(items, refs.value, { day, slot }, ids), fill(t("add.done"), { name: label }));
      setSaving(false);
      if (done) void navigate(controls.closeHref);
      else setError(t("add.need"));
      return;
    }
    if (picked?.kind === "food" && quantity !== null) {
      ref = { kind: "food", foodId: picked.food.id, quantity } as const;
      name = picked.food.name;
    } else if (picked?.kind === "recipe") {
      const count = Number(servings.replace(",", "."));
      ref = { kind: "recipe", recipeId: picked.recipe.id, servings: count } as const;
      name = picked.recipe.name;
    }
    if (ref === undefined || name === undefined) {
      setError(t("add.need"));
      return;
    }
    const made = ref;
    const label = name;
    setSaving(true);
    const done = await controls.perform({ kind: "add", name: label }, (items) => addItem(items, { id: controls.newId(), day, slot, ref: made }), fill(t("add.done"), { name: label }));
    setSaving(false);
    if (done) void navigate(controls.closeHref);
    else setError(t("add.need"));
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("add.title")}>
      <h2 className={styles["formTitle"]}>
        {t("add.title")} · {format.dayLabel(day)}
      </h2>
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
      {foodHits.length === 0 && recipeHits.length === 0 && <p className={styles["muted"]}>{t("add.none")}</p>}
      <div className={styles["choices"]} role="group" aria-label={t("add.food")}>
        {foodHits.map((hit) => (
          <Chip
            key={hit.food.id}
            selected={picked?.kind === "food" && picked.food.id === hit.food.id}
            onToggle={(selected) => {
              setPicked(selected ? { kind: "food", food: hit.food } : null);
              setQuantity(suggestedQuantity(hit.food, data.plan));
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
      {picked?.kind === "food" && (
        <QuantityField
          key={`${picked.food.id}:${start?.turn ?? 0}`}
          label={t("add.amount")}
          unitLabel={t("add.unit")}
          units={unitsFor(picked.food)}
          unitName={(u) => fmt.unit(u)}
          messages={{ negative: t("q.negative"), notANumber: t("q.notANumber"), incompatible: t("q.incompatible") }}
          decimalSeparator={locale === "it" ? "," : "."}
          defaultValue={start?.quantity ?? quantity ?? suggestedQuantity(picked.food, data.plan)}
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
      {picked?.kind === "recipe" && (
        <div className={styles["choices"]}>
          <Chip selected={asIngredients} onToggle={setAsIngredients}>
            {t("add.asIngredients")}
          </Chip>
        </div>
      )}
      {picked?.kind === "recipe" && !asIngredients && <Field label={t("add.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
      <Field label={t("add.day")} type="date" value={day} onChange={(event) => { if (isIsoDate(event.target.value)) setDay(event.target.value); }} />
      <label className={styles["selectRow"]}>
        {t("add.meal")}
        <select className={styles["select"]} value={slot} onChange={(event) => setSlot(event.target.value)}>
          {(slots.includes(slot) ? slots : [...slots, slot]).map((s) => (
            <option key={s} value={s}>
              {format.slot(s)}
            </option>
          ))}
        </select>
      </label>
      <ActionBar tertiary={<CloseLink controls={controls} />} primary={<Button busy={saving} onClick={() => void add()}>{t("add.button")}</Button>} />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

