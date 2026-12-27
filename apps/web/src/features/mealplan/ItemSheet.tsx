import { createFreeIntake, moveItem, type IsoDate, type PlanRef, type Quantity } from "@sinew/domain";
import { ActionBar, Badge, Button, buttonClassName, Callout, ConfirmAction, Disclosure, Facts, Field, QuantityField, Section, Sheet, Switch, DayStrip } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import type { Controls } from "./controls";
import { recipeSeedState } from "../foods/lib/recipe-seed";
import { FreeFields, useFreeForm } from "./FreeForm";
import { buildDay, mealIngredients, removeItem, setLocked, setRef, slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { PackChips } from "./PackChips";
import { SlotPick } from "./SlotPick";

/**
 * One entry of the plan: what it is (energy and macros), how much of it, where it goes, and its removal, apart and confirmed. Each
 * action is one undoable step. The filled button saves the quantity; the tonal one appears when a new place was chosen and says where.
 */
export function ItemSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const item = data.plan.find((i) => i.id === place.item);
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [turn, setTurn] = useState(0);
  const [chosen, setChosen] = useState<Quantity | null>(null);
  const treat = useFreeForm(item?.ref.kind === "free" ? item.ref.free : undefined);
  const [servings, setServings] = useState(item?.ref.kind === "recipe" ? String(item.ref.servings) : "1");
  const [slot, setSlot] = useState(item?.slot ?? "lunch");
  const [day, setDay] = useState<IsoDate>(item?.day ?? place.date);
  const [error, setError] = useState<string | null>(null);
  const close = (): void => void navigate(controls.closeHref);

  if (item === undefined) {
    return (
      <Sheet title={t("item.sheet")} closeLabel={t("mp.close")} onClose={close}>
        <p className={styles["muted"]}>{t("item.missing")}</p>
      </Sheet>
    );
  }
  const ref = item.ref;
  const food = ref.kind === "food" ? data.foods.get(ref.foodId) : undefined;
  const name = ref.kind === "free" ? (ref.free.label ?? t("treat.name")) : ref.kind === "food" ? (food?.name ?? t("mp.unknownFood")) : (data.recipes.get(ref.recipeId)?.name ?? t("mp.unknownFood"));
  const ingredients = mealIngredients(data.plan, { day: item.day, slot: item.slot }, data.recipes);
  const slots = slotsOf(data.plan);
  const locked = item.locked === true;
  const line = buildDay(item.day, data, controls.targets).slots.flatMap((s) => s.lines).find((l) => l.item.id === item.id);
  const moved = day !== item.day || slot !== item.slot;

  const grams = (value: number | null): string => (value === null ? "–" : `${fmt.number(Math.round(value))} g`);
  const facts =
    line === undefined
      ? []
      : [
          { label: t("n.kcal"), value: line.kcal === null ? "–" : `${fmt.number(Math.round(line.kcal))} kcal` },
          { label: t("n.protein"), value: grams(line.protein) },
          { label: t("n.carbs"), value: grams(line.carbs) },
          { label: t("n.fat"), value: grams(line.fat) },
        ];
  const where = format.meal({ day: item.day, slot: item.slot }, true);

  const save = async (): Promise<void> => {
    let next: PlanRef | null;
    if (ref.kind === "free") {
      const typed = treat.read();
      const made = typed === null ? null : createFreeIntake(typed);
      next = made?.ok === true ? { kind: "free", free: made.value } : null;
    } else if (ref.kind === "food") next = quantity === null ? null : { kind: "food", foodId: ref.foodId, quantity };
    else next = { kind: "recipe", recipeId: ref.recipeId, servings: Number(servings.replace(",", ".")) };
    if (next === null) {
      setError(t("add.need"));
      return;
    }
    const done = await controls.perform({ kind: "quantity", name }, (items) => setRef(items, item.id, next), fill(t("item.done"), { name }));
    if (done) close();
    else setError(t("add.need"));
  };

  const move = async (): Promise<void> => {
    const done = await controls.perform({ kind: "move-item", name, day, slot }, (items) => moveItem(items, item.id, day, slot), fill(t("item.done"), { name }));
    if (done) close();
  };

  const saveAsRecipe = (): void => {
    if (ingredients === null) return;
    void navigate("/recipes/new", { state: recipeSeedState({ name: format.slot(item.slot), ingredients: ingredients.map((i) => ({ foodId: i.foodId, quantity: { amount: i.quantity.amount, unit: i.quantity.unit } })) }) });
  };

  const toggleLock = async (next: boolean): Promise<void> => {
    await controls.perform({ kind: "lock", name, locked: next }, (items) => setLocked(items, item.id, next), fill(t(next ? "item.lockedDone" : "item.unlockedDone"), { name }));
  };

  const remove = async (): Promise<void> => {
    const done = await controls.perform({ kind: "remove", name }, (items) => removeItem(items, item.id), fill(t("item.removed"), { name }));
    if (done) close();
  };

  return (
    <Sheet
      title={name}
      subtitle={line?.cost === null || line === undefined ? where : `${where} · ${format.cost(line.cost)}`}
      meta={locked ? <Badge description={t("item.locked")}>{t("mp.locked")}</Badge> : undefined}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={fill(t("item.title"), { name })}
          secondary={
            moved ? (
              <Button variant="tonal" disabled={locked} onClick={() => void move()}>
                {fill(t("item.moveTo"), { meal: format.meal({ day, slot }, day !== item.day) })}
              </Button>
            ) : undefined
          }
          primary={<Button onClick={() => void save()}>{t("item.save")}</Button>}
        />
      }
    >
      {facts.length > 0 && <Facts layout="grid" items={facts} />}
      {ref.kind !== "free" && (
        <div>
          <Link className={buttonClassName("tonal")} to={controls.href({ sheet: "swap", item: item.id })}>
            {t("swap.open")}
          </Link>
        </div>
      )}
      <Section title={t("item.quantity")}>
        <div className={styles["stack"]}>
          {ref.kind === "food" && food !== undefined && (
            <>
              <QuantityField
                key={`${item.id}:${turn}`}
                label={t("add.amount")}
                unitLabel={t("add.unit")}
                units={unitsFor(food)}
                unitName={(u) => fmt.unit(u)}
                messages={{ negative: t("q.negative"), notANumber: t("q.notANumber"), incompatible: t("q.incompatible") }}
                decimalSeparator={locale === "it" ? "," : "."}
                defaultValue={chosen ?? ref.quantity}
                onChange={(value) => setQuantity(value)}
              />
              <PackChips
                food={food}
                format={format}
                current={quantity ?? ref.quantity}
                onPick={(q) => {
                  setChosen(q);
                  setQuantity(q);
                  setTurn((n) => n + 1);
                }}
              />
            </>
          )}
          {ref.kind === "free" && <FreeFields form={treat} format={format} />}
          {ref.kind === "recipe" && <Field label={t("add.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
          {error !== null && (
            <p className={styles["error"]} role="alert">
              {error}
            </p>
          )}
        </div>
      </Section>
      <Disclosure title={t("item.move")} meta={format.meal({ day, slot }, day !== item.day)}>
        <div className={styles["stack"]}>
          <DayStrip format={format.dayStrip} label={t("add.day")} anchor={item.day} value={day} onChange={setDay} />
          <SlotPick format={format} label={t("add.meal")} slots={slots} value={slot} onChange={setSlot} />
        </div>
      </Disclosure>
      <Disclosure title={t("item.more")} open={locked}>
        <div className={styles["stack"]}>
          <Switch checked={locked} onChange={(next) => void toggleLock(next)}>
            {t("item.lock")}
          </Switch>
          {locked && <Callout flat>{t("item.locked")}</Callout>}
          {!(line?.eaten ?? false) && (
            <div className={styles["stack"]}>
              <p className={styles["muted"]}>{t("skip.hint")}</p>
              <div>
                <Button variant="tonal" onClick={() => line !== undefined && void controls.skipLine(line, !line.skipped).then((done) => done && close())}>
                  {t(line?.skipped === true ? "skip.restore" : "skip.action")}
                </Button>
              </div>
            </div>
          )}
          {ingredients !== null && (
            <div className={styles["stack"]}>
              <p className={styles["muted"]}>{t("item.saveAsRecipeHint")}</p>
              <div>
                <Button variant="tonal" onClick={saveAsRecipe}>
                  {t("item.saveAsRecipe")}
                </Button>
              </div>
            </div>
          )}
          <div>
            <ConfirmAction label={t("item.remove")} prompt={fill(t("item.removeAsk"), { name })} confirmLabel={t("item.remove")} cancelLabel={t("item.keep")} disabled={locked} onConfirm={() => void remove()} />
          </div>
        </div>
      </Disclosure>
    </Sheet>
  );
}
