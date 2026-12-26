import type { DataContext } from "@sinew/data";
import type { Food, IsoDate, Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, QuantityField, SegmentedControl, Sheet } from "@sinew/ui";
import { useState, type KeyboardEvent } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import { startingQuantity, type Usual } from "./usual";
import { addExtra, addWish } from "./actions";
import { SHOPPING_MESSAGES } from "./messages";
import { parseEuro } from "./money-input";
import styles from "./Shopping.module.css";

const MAX_SUGGESTIONS = 6;
/** The foods bought before that are offered while nothing is typed. */
const MAX_USUAL = 6;

type Kind = "food" | "extra";

interface Props {
  readonly ctx: DataContext;
  readonly foods: ReadonlyMap<string, Food>;
  readonly today: IsoDate;
  /** What was bought before, the latest first, with the usual amount: offered before anything is typed, and the amount a picked food starts with. */
  readonly usual?: readonly Usual[];
  /** Tells the screen what was added, so it can say so in one place. */
  readonly onDone: (text: string) => void;
  readonly onClose: () => void;
  /** Which kind the sheet opens on: what is thought of in the aisles is mostly not food. */
  readonly first?: Kind;
}

/**
 * «Add to the list»: a food with a quantity (the list itself is derived, so this only writes a wish) or something that is not food, with
 * an optional expected price. One sheet, one choice at the top, one filled button that says what will be added.
 */
export function AddSheet({ ctx, foods, today, usual = [], onDone, onClose, first = "food" }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const [kind, setKind] = useState<Kind>(first);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Food | null>(null);
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const text = search.trim().toLocaleLowerCase();
  const matches =
    text === ""
      ? []
      : [...foods.values()]
          .filter((food) => `${food.name} ${food.brand ?? ""}`.toLocaleLowerCase().includes(text))
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, MAX_SUGGESTIONS);

  /** Choosing a food fills in the amount it is usually bought in (or one pack); a second tap on it takes the choice back. */
  const pick = (food: Food | null): void => {
    setPicked(food);
    setQuantity(food === null ? null : startingQuantity(food, usual));
    setError(null);
  };

  const addFood = async (): Promise<void> => {
    if (picked === null || quantity === null || !(quantity.amount > 0)) {
      setError(t("shop.addFoodNeed"));
      return;
    }
    setSaving(true);
    const added = await addWish(ctx, picked, quantity, today);
    setSaving(false);
    if (!added.ok) {
      setError(fill(t("shop.failed"), { reason: added.error }));
      return;
    }
    onDone(fill(t("shop.addFoodDone"), { name: picked.name }));
    onClose();
  };

  /** A thing that is not food: with the name typed in the search it is one tap (no price, no repeat; the sheet of the product has them). */
  const addTypedProduct = async (): Promise<void> => {
    setSaving(true);
    const added = await addExtra(ctx, search, null, null);
    setSaving(false);
    if (!added.ok) {
      setError(added.error === "invalid-name" ? t("shop.addExtraInvalidName") : fill(t("shop.failed"), { reason: added.error }));
      return;
    }
    onDone(fill(t("shop.addExtraDone"), { name: added.value.name }));
    onClose();
  };

  const addProduct = async (): Promise<void> => {
    const money = parseEuro(price);
    if (money === "invalid") {
      setError(t("shop.addExtraInvalidPrice"));
      return;
    }
    const every = repeat.trim() === "" ? null : Number(repeat.trim());
    if (every !== null && (!Number.isSafeInteger(every) || every < 1)) {
      setError(t("shop.addExtraInvalidRepeat"));
      return;
    }
    setSaving(true);
    const added = await addExtra(ctx, name, money, every);
    setSaving(false);
    if (!added.ok) {
      setError(added.error === "invalid-name" ? t("shop.addExtraInvalidName") : fill(t("shop.failed"), { reason: added.error }));
      return;
    }
    onDone(fill(t("shop.addExtraDone"), { name: added.value.name }));
    onClose();
  };

  const ready = kind === "food" ? picked !== null && quantity !== null : name.trim() !== "";
  /** Enter adds when everything needed is there (not on a button or the unit list, where Enter has its own job). */
  const onEnter = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Enter" || !ready || saving || event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement) return;
    event.preventDefault();
    void (kind === "food" ? addFood() : addProduct());
  };
  const offered = text === "" ? usual.slice(0, MAX_USUAL).map((u) => u.food) : matches;
  const exact = matches.some((food) => food.name.toLocaleLowerCase() === text);

  return (
    <Sheet
      title={t("shop.add")}
      closeLabel={t("shop.close")}
      onClose={onClose}
      focusField
      actions={
        <ActionBar
          label={t("shop.add")}
          primary={
            <Button busy={saving} disabled={kind === "food" ? picked === null : name.trim() === ""} onClick={() => void (kind === "food" ? addFood() : addProduct())}>
              {kind === "food" ? (picked === null ? t("shop.addFoodButton") : fill(t("shop.addNamed"), { name: picked.name })) : t("shop.addExtraButton")}
            </Button>
          }
        />
      }
    >
      <SegmentedControl
        layout="fill"
        label={t("shop.addKind")}
        value={kind}
        options={[
          { value: "food", label: t("shop.addFood") },
          { value: "extra", label: t("shop.addExtra") },
        ]}
        onChange={(value) => {
          setKind(value);
          setError(null);
        }}
      />
      {kind === "food" ? (
        <div className={styles["stack"]} onKeyDown={onEnter}>
          <Field
            label={t("shop.addFoodSearch")}
            type="search"
            enterKeyHint="done"
            autoComplete="off"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              pick(null);
            }}
          />
          {text !== "" && matches.length === 0 && <p className={styles["note"]}>{t("shop.addFoodNone")}</p>}
          {offered.length > 0 && (
            <>
              {text === "" && <p className={styles["note"]}>{t("shop.addUsual")}</p>}
              <div className={styles["choices"]}>
                {offered.map((food) => (
                  <Chip key={food.id} selected={picked?.id === food.id} onToggle={(selected) => pick(selected ? food : null)}>
                    {food.name}
                  </Chip>
                ))}
              </div>
            </>
          )}
          {text !== "" && !exact && picked === null && (
            <Button variant="tonal" busy={saving} onClick={() => void addTypedProduct()}>
              {fill(t("shop.addAsProduct"), { name: search.trim() })}
            </Button>
          )}
          {picked !== null && (
            <QuantityField
              key={picked.id}
              label={t("shop.addFoodAmount")}
              unitLabel={t("shop.addFoodUnit")}
              units={unitsFor(picked)}
              unitName={(u) => format.unit(u)}
              messages={{ negative: t("shop.negative"), notANumber: t("shop.notANumber"), incompatible: t("shop.incompatible") }}
              decimalSeparator={locale === "it" ? "," : "."}
              defaultValue={quantity}
              onChange={(value) => setQuantity(value)}
            />
          )}
        </div>
      ) : (
        <div className={styles["stack"]} onKeyDown={onEnter}>
          <Field label={t("shop.addExtraName")} hint={t("shop.addExtraNameHint")} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" enterKeyHint="done" />
          <Field label={t("shop.addExtraPrice")} hint={t("shop.addExtraPriceHint")} inputMode="decimal" autoComplete="off" enterKeyHint="done" value={price} onChange={(event) => setPrice(event.target.value)} />
          <Field label={t("shop.addExtraRepeat")} hint={t("shop.addExtraRepeatHint")} inputMode="numeric" autoComplete="off" enterKeyHint="done" value={repeat} onChange={(event) => setRepeat(event.target.value)} />
        </div>
      )}
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
