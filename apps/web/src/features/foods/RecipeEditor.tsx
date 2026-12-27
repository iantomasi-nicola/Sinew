import { putRecord, recipeToData, type FoodPrice } from "@sinew/data";
import { createQuantity, FOOD_ROLES, normalizeName, type Food, type FoodRole, type Recipe, type Unit } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, Disclosure, EmptyState, Field, IconButton, QuantityField } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Icon } from "../../icons/Icon";
import { SelectField, TextAreaField } from "./components/controls";
import { RecipeTotals } from "./components/RecipeTotals";
import styles from "./Foods.module.css";
import { deleteRecords } from "./lib/flash";
import { parseDecimal } from "./lib/numbers";
import { buildRecipe, previewRecipe, RecipeDraftSchema, sameRecipeForm, unitsFor, type RecipeDraft, type RecipeForm, type RecipeProblem } from "./lib/recipe-form";
import { summarizeRecipe } from "./lib/recipe-totals";
import { mainRole, moveItem, scaleRecipeForm } from "./lib/recipe-tools";
import { matchesFood } from "./lib/search";
import { useDraft } from "./lib/use-draft";
import { FoodNutriBadge } from "./photo/FoodNutriBadge";
import { FOODS_MESSAGES, type FoodsKey } from "./messages";

export interface RecipeEditorProps {
  readonly runtime: AppRuntime;
  /** The id of the recipe being edited, or `null` for a new one. */
  readonly id: string | null;
  readonly baseline: RecipeForm;
  readonly foods: readonly Food[];
  readonly prices: ReadonlyMap<string, FoodPrice>;
  /** The recipes already stored: a new one with the same name is flagged (merging is the person's choice, never automatic). */
  readonly recipes: readonly Recipe[];
  readonly routeKey: string;
}

const UNIT_KEYS: Readonly<Record<Unit, FoodsKey>> = { g: "unit.g", kg: "unit.kg", ml: "unit.ml", l: "unit.l", piece: "unit.piece", pack: "unit.pack" };
const MAX_SUGGESTIONS = 8;

/** Creates or edits one recipe: ingredients with quantities, portions, live totals. Same draft rule as a food. */
export function RecipeEditor({ runtime, id, baseline, foods, prices, recipes, routeKey }: RecipeEditorProps) {
  const t = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { draft, setDraft, dirty, restored, version, discard, finish } = useDraft<RecipeDraft>({
    routeKey,
    schema: RecipeDraftSchema,
    baseline: { form: baseline },
    same: (a, b) => sameRecipeForm(a.form, b.form),
  });
  const { form } = draft;
  const [problems, setProblems] = useState<readonly RecipeProblem[]>([]);
  const [invalidRows, setInvalidRows] = useState<ReadonlySet<string>>(new Set());
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [scaleTo, setScaleTo] = useState("");
  const [scaleError, setScaleError] = useState(false);

  const foodById = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const priceByFood = useMemo(() => new Map([...prices].map(([foodId, p]) => [foodId, p.price])), [prices]);
  const preview = useMemo(() => previewRecipe(form, foodById), [form, foodById]);
  const summary = useMemo(() => summarizeRecipe(preview, foodById, priceByFood), [preview, foodById, priceByFood]);
  const servingsNow = (() => {
    const parsed = parseDecimal(form.servings);
    return parsed.kind === "number" && Number.isSafeInteger(parsed.value) && parsed.value >= 1 ? parsed.value : 1;
  })();
  // Another recipe with the same name: shown while writing, with a link to open it instead of making a second one (SNW-954).
  const sameName = useMemo(() => {
    const wanted = normalizeName(form.name);
    return wanted === "" ? [] : recipes.filter((r) => r.id !== id && normalizeName(r.name) === wanted);
  }, [recipes, form.name, id]);
  const mainFoodRole = useMemo(() => mainRole(form.ingredients, foodById), [form.ingredients, foodById]);
  const uncounted = form.ingredients.length - (preview?.ingredients.length ?? 0);

  const change = (patch: Partial<RecipeForm>): void => setDraft((current) => ({ form: { ...current.form, ...patch } }));
  const suggestions = useMemo(() => {
    const taken = new Set(form.ingredients.map((i) => i.foodId));
    return foods.filter((f) => !taken.has(f.id) && matchesFood(f, pick)).sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base" })).slice(0, MAX_SUGGESTIONS);
  }, [foods, form.ingredients, pick, locale]);

  function addIngredient(food: Food): void {
    const amount = createQuantity(100, food.basis);
    const rowId = runtime.data.ctx.newId();
    change({ ingredients: [...form.ingredients, { rowId, foodId: food.id, quantity: amount.ok ? { amount: amount.value.amount, unit: food.basis } : null }] });
    setPick("");
  }
  const setRow = (rowId: string, quantity: { readonly amount: number; readonly unit: Unit } | null): void =>
    setDraft((current) => ({ form: { ...current.form, ingredients: current.form.ingredients.map((row) => (row.rowId === rowId ? { ...row, quantity: quantity === null ? null : { amount: quantity.amount, unit: quantity.unit } } : row)) } }));
  const setRowStatus = (rowId: string, invalid: boolean): void =>
    setInvalidRows((current) => {
      if (current.has(rowId) === invalid) return current;
      const next = new Set(current);
      if (invalid) next.add(rowId);
      else next.delete(rowId);
      return next;
    });
  const removeRow = (rowId: string): void => {
    setRowStatus(rowId, false);
    change({ ingredients: form.ingredients.filter((row) => row.rowId !== rowId) });
  };

  function scale(): void {
    const scaled = scaleRecipeForm(form, scaleTo, () => runtime.data.ctx.newId());
    setScaleError(scaled === null);
    if (scaled === null) return;
    setDraft(() => ({ form: scaled }));
    setScaleTo("");
  }

  function discardChanges(): void {
    discard();
    setProblems([]);
    setInvalidRows(new Set());
  }

  async function save(): Promise<void> {
    if (busy) return;
    const ctx = runtime.data.ctx;
    const recipeId = id ?? ctx.newId();
    const recipe = buildRecipe(form, recipeId);
    const found: RecipeProblem[] = recipe.ok ? [] : [...recipe.error];
    for (const rowId of invalidRows) found.push({ field: "ingredients", rowId, code: "quantity" });
    setProblems(found);
    if (!recipe.ok || found.length > 0) return;
    setBusy(true);
    setFailure(null);
    const written = await putRecord(ctx, { collection: "recipes", id: recipeId }, recipeToData(recipe.value));
    if (!written.ok) {
      setFailure(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
      setBusy(false);
      return;
    }
    finish();
    void navigate("/recipes", { state: { kind: "saved", name: recipe.value.name } });
  }

  async function remove(): Promise<void> {
    if (id === null || busy) return;
    setBusy(true);
    const restore = await deleteRecords(runtime, [{ collection: "recipes", id }]);
    if (restore === "failed") {
      setFailure(t("edit.deleteFailed"));
      setBusy(false);
      return;
    }
    finish();
    void navigate("/recipes", { state: { kind: "deleted", name: baseline.name, restore } });
  }

  const problemFor = (field: RecipeProblem["field"]): string | undefined => {
    const found = problems.find((p) => p.field === field && p.rowId === undefined);
    return found === undefined ? undefined : t(`recipe.problem.${found.code}`);
  };
  const quantityMessages = { negative: t("qty.negative"), notANumber: t("qty.notANumber"), incompatible: t("qty.incompatible") };
  const separator = locale === "it" ? "," : ".";
  const nameError = problemFor("name");
  const servingsError = problemFor("servings");
  const timeError = problemFor("time");
  const portionError = problemFor("portion");

  return (
    <div className={styles["column"]}>
      {restored && (
        <p className={styles["notice"]} role="status">
          <span className={styles["noticeText"]}>{t("draft.restored")}</span>
        </p>
      )}
      <div className={styles["form"]}>
        <section className={styles["section"]} aria-labelledby="recipe-basics">
          <h2 id="recipe-basics" className={styles["sectionTitle"]}>
            {t("recipe.basics")}
          </h2>
          <Field label={t("recipe.name")} name="name" autoComplete="off" value={form.name} onChange={(event) => change({ name: event.target.value })} {...(nameError === undefined ? {} : { error: nameError })} />
          {sameName.length > 0 && (
            <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
              <span className={styles["noticeText"]}>
                {t("recipe.sameName")} {sameName.map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ", "}
                    <Link to={`/recipes/${r.id}`}>{r.name}</Link>
                  </span>
                ))}
              </span>
            </p>
          )}
          <Field label={t("recipe.servings")} name="servings" inputMode="numeric" autoComplete="off" value={form.servings} onChange={(event) => change({ servings: event.target.value })} {...(servingsError === undefined ? {} : { error: servingsError })} />
        </section>

        <Disclosure title={t("recipe.scale")}>
          <p className={styles["fieldHint"]}>{t("recipe.scaleHint")}</p>
          <Field label={t("recipe.scaleTo")} name="scale-to" inputMode="numeric" autoComplete="off" value={scaleTo} onChange={(event) => setScaleTo(event.target.value)} {...(scaleError ? { error: t("recipe.scaleInvalid") } : {})} />
          <div>
            <Button variant="tonal" disabled={form.ingredients.length === 0} onClick={scale}>
              {t("recipe.scaleAction")}
            </Button>
          </div>
        </Disclosure>

        <section className={styles["section"]} aria-labelledby="recipe-ingredients">
          <h2 id="recipe-ingredients" className={styles["sectionTitle"]}>
            {t("recipe.ingredients")}
          </h2>
          {form.ingredients.length === 0 && <p className={styles["lead"]}>{t("recipe.noIngredients")}</p>}
          {problemFor("ingredients") !== undefined && (
            <p className={styles["fieldError"]} role="alert">
              {problemFor("ingredients")}
            </p>
          )}
          <ul className={styles["list"]}>
            {form.ingredients.map((row, index) => {
              const food = foodById.get(row.foodId);
              const rowProblem = problems.some((p) => p.rowId === row.rowId);
              return (
                <li
                  key={row.rowId}
                  className={styles["ingredient"]}
                  onKeyDown={(event) => {
                    // Alt+↑ / Alt+↓ on any control of the row moves it, as the buttons do.
                    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
                    event.preventDefault();
                    change({ ingredients: moveItem(form.ingredients, index, event.key === "ArrowUp" ? -1 : 1) });
                  }}
                >
                  <div className={styles["ingredientHead"]}>
                    <span className={styles["ingredientName"]}>{food === undefined ? t("recipe.foodGone") : food.name}</span>
                    <IconButton label={`${t("recipe.moveUp")} ${food?.name ?? t("recipe.foodGone")}`} disabled={index === 0} onClick={() => change({ ingredients: moveItem(form.ingredients, index, -1) })}>
                      <Icon name="up" />
                    </IconButton>
                    <IconButton label={`${t("recipe.moveDown")} ${food?.name ?? t("recipe.foodGone")}`} disabled={index === form.ingredients.length - 1} onClick={() => change({ ingredients: moveItem(form.ingredients, index, 1) })}>
                      <Icon name="down" />
                    </IconButton>
                    <IconButton label={`${t("recipe.remove")} ${food?.name ?? t("recipe.foodGone")}`} onClick={() => removeRow(row.rowId)}>
                      <Icon name="trash" />
                    </IconButton>
                  </div>
                  {food !== undefined && (
                    <QuantityField
                      key={`${row.rowId}-${version}`}
                      label={t("recipe.quantity")}
                      unitLabel={t("qty.unit")}
                      units={unitsFor(food)}
                      unitName={(unit) => t(UNIT_KEYS[unit])}
                      messages={quantityMessages}
                      decimalSeparator={separator}
                      defaultValue={(() => {
                        if (row.quantity === null) return null;
                        const made = createQuantity(row.quantity.amount, row.quantity.unit);
                        return made.ok ? made.value : null;
                      })()}
                      onChange={(value, status) => {
                        setRowStatus(row.rowId, status === "invalid");
                        setRow(row.rowId, value);
                      }}
                    />
                  )}
                  {rowProblem && (
                    <p className={styles["fieldError"]} role="alert">
                      {t("recipe.problem.quantity")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {foods.length === 0 ? (
            <EmptyState
              title={t("recipe.noFoodsTitle")}
              action={
                <Link to="/foods/new" className={buttonClassName("tonal")}>
                  {t("foods.new")}
                </Link>
              }
            >
              {t("recipe.noFoodsBody")}
            </EmptyState>
          ) : (
            <>
              <Field label={t("recipe.add")} type="search" name="pick" autoComplete="off" value={pick} onChange={(event) => setPick(event.target.value)} />
              {suggestions.length > 0 && (
                <ul className={styles["pick"]}>
                  {suggestions.map((food) => (
                    <li key={food.id}>
                      <button type="button" className={styles["pickButton"]} onClick={() => addIngredient(food)}>
                        <span>
                          {food.name}
                          {food.brand !== null && ` · ${food.brand}`}
                        </span>
                        <span className={styles["pickEnd"]}>
                          <FoodNutriBadge food={food} />
                          <span className={styles["lead"]}>{t("recipe.addAction")}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {pick.trim() !== "" && suggestions.length === 0 && <p className={styles["lead"]}>{t("recipe.noSuggestions")}</p>}
            </>
          )}
        </section>

        <section className={styles["section"]} aria-labelledby="recipe-totals">
          <h2 id="recipe-totals" className={styles["sectionTitle"]}>
            {t("recipe.totals")}
          </h2>
          {uncounted > 0 && <p className={styles["lead"]}>{t("totals.uncounted").replace("{n}", String(uncounted))}</p>}
          <RecipeTotals summary={summary} servings={servingsNow} foods={foodById} locale={locale} />
        </section>

        <Disclosure title={t("recipe.more")}>
          <Field label={t("recipe.time")} name="time" inputMode="numeric" autoComplete="off" value={form.time} onChange={(event) => change({ time: event.target.value })} {...(timeError === undefined ? {} : { error: timeError })} />
          <TextAreaField label={t("recipe.method")} name="method" value={form.method} onChange={(event) => change({ method: event.target.value })} />
          <SelectField
            label={t("recipe.role")}
            value={form.role}
            options={[{ value: "", label: t("form.roleNone") }, ...FOOD_ROLES.map((role) => ({ value: role, label: t(`role.${role}`) }))]}
            onChange={(value) => change({ role: FOOD_ROLES.find((role): role is FoodRole => role === value) ?? "" })}
          />
          {mainFoodRole !== null && mainFoodRole !== form.role && (
            <Button variant="tonal" onClick={() => change({ role: mainFoodRole })}>
              {t("recipe.roleCopy").replace("{role}", t(`role.${mainFoodRole}`))}
            </Button>
          )}
          <p className={styles["fieldHint"]}>{t("recipe.roleHint")}</p>
          {(form.role !== "" || form.portionMin.trim() !== "" || form.portionMax.trim() !== "") && (
            <div className={styles["rangePair"]}>
              <Field label={t("recipe.portionMin")} name="portionMin" inputMode="decimal" autoComplete="off" value={form.portionMin} onChange={(event) => change({ portionMin: event.target.value })} {...(portionError === undefined ? {} : { error: portionError })} />
              <Field label={t("recipe.portionMax")} name="portionMax" inputMode="decimal" autoComplete="off" value={form.portionMax} onChange={(event) => change({ portionMax: event.target.value })} />
            </div>
          )}
        </Disclosure>
      </div>

      {problems.length > 0 && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>{t("edit.fixFields")}</span>
        </p>
      )}
      {failure !== null && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>
            {t("edit.saveFailed")} {failure}
          </span>
        </p>
      )}
      <ActionBar
        sticky
        primary={
          <Button busy={busy} onClick={() => void save()}>
            {t("edit.save")}
          </Button>
        }
        {...(dirty
          ? {
              tertiary: (
                <Button variant="text" onClick={discardChanges}>
                  {t("draft.discard")}
                </Button>
              ),
            }
          : {})}
      />
      {id !== null && (
        <Card className={styles["removal"]} aria-label={t("recipe.delete")}>
          <p className={styles["fieldHint"]}>
            {t("recipe.duplicateHint")} {t("edit.deleteHint")}
          </p>
          <div className={styles["removalActions"]}>
            <Link to={`/recipes/new?from=${id}`} className={buttonClassName("tonal")}>
              {t("recipe.duplicate")}
            </Link>
            <Button variant="danger" busy={busy} onClick={() => void remove()}>
              {t("recipe.delete")}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
