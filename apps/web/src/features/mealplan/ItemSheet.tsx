import { moveItem, type Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Disclosure, Field, QuantityField } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import type { Controls } from "./controls";
import { removeItem, setLocked, setRef, slotsOf } from "./mealplan";
import { PackChips } from "./PackChips";
import styles from "./MealPlan.module.css";
import { CloseLink } from "./CloseLink";

/** Change the quantity (or the servings) of one entry, move it to another meal, or take it off the plan. Each is one undoable step. */
export function ItemSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const item = data.plan.find((i) => i.id === place.item);
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [turn, setTurn] = useState(0);
  const [chosen, setChosen] = useState<Quantity | null>(null);
  const [servings, setServings] = useState(item?.ref.kind === "recipe" ? String(item.ref.servings) : "1");
  const [slot, setSlot] = useState(item?.slot ?? "lunch");
  const [day, setDay] = useState(item?.day ?? place.date);
  const [error, setError] = useState<string | null>(null);

  if (item === undefined) return <p className={styles["muted"]}>{t("item.missing")}</p>;
  const ref = item.ref;
  const food = ref.kind === "food" ? data.foods.get(ref.foodId) : undefined;
  const name = ref.kind === "food" ? (food?.name ?? t("mp.unknownFood")) : (data.recipes.get(ref.recipeId)?.name ?? t("mp.unknownFood"));
  const slots = slotsOf(data.plan);
  const locked = item.locked === true;

  const save = async (): Promise<void> => {
    const next = ref.kind === "food" ? (quantity === null ? null : ({ kind: "food", foodId: ref.foodId, quantity } as const)) : ({ kind: "recipe", recipeId: ref.recipeId, servings: Number(servings.replace(",", ".")) } as const);
    if (next === null) {
      setError(t("add.need"));
      return;
    }
    const done = await controls.perform({ kind: "quantity", name }, (items) => setRef(items, item.id, next), fill(t("item.done"), { name }));
    if (done) void navigate(controls.closeHref);
    else setError(t("add.need"));
  };

  const move = async (): Promise<void> => {
    const done = await controls.perform({ kind: "move-item", name, day, slot }, (items) => moveItem(items, item.id, day, slot), fill(t("item.done"), { name }));
    if (done) void navigate(controls.closeHref);
  };

  const toggleLock = async (next: boolean): Promise<void> => {
    await controls.perform({ kind: "lock", name, locked: next }, (items) => setLocked(items, item.id, next), fill(t(next ? "item.lockedDone" : "item.unlockedDone"), { name }));
  };

  const remove = async (): Promise<void> => {
    const done = await controls.perform({ kind: "remove", name }, (items) => removeItem(items, item.id), fill(t("item.removed"), { name }));
    if (done) void navigate(controls.closeHref);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={fill(t("item.title"), { name })}>
      <h2 className={styles["formTitle"]}>{fill(t("item.title"), { name })}</h2>
      {ref.kind === "food" && food !== undefined && (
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
      )}
      {ref.kind === "food" && food !== undefined && (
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
      )}
      {ref.kind === "recipe" && <Field label={t("add.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
      <div className={styles["choices"]}>
        <Chip selected={locked} onToggle={(next) => void toggleLock(next)}>
          {t("item.lock")}
        </Chip>
      </div>
      {locked && <p className={styles["muted"]}>{t("item.locked")}</p>}
      <Disclosure title={t("item.move")}>
        <div className={styles["form"]}>
          <Field label={t("add.day")} type="date" value={day} onChange={(event) => setDay(event.target.value as typeof day)} />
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
          <ActionBar secondary={<Button variant="tonal" disabled={locked} onClick={() => void move()}>{t("item.moveButton")}</Button>} />
        </div>
      </Disclosure>
      <ActionBar
        tertiary={<CloseLink controls={controls} />}
        primary={<Button onClick={() => void save()}>{t("item.save")}</Button>}
        destructive={<Button variant="danger" disabled={locked} onClick={() => void remove()}>{t("item.remove")}</Button>}
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
