import type { DataContext } from "@sinew/data";
import type { Food, IsoDate, Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, QuantityField } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import { addExtra, addWish } from "./actions";
import { SHOPPING_MESSAGES } from "./messages";
import { parseEuro } from "./money-input";
import styles from "./Shopping.module.css";

const MAX_SUGGESTIONS = 6;

interface Props {
  readonly ctx: DataContext;
  readonly foods: ReadonlyMap<string, Food>;
  readonly today: IsoDate;
  /** Tells the screen what was added, so it can say so in one place. */
  readonly onDone: (text: string) => void;
}

/** Quick add of a food (with a quantity) to the list. The list itself is derived: this only writes a wish. */
function AddFood({ ctx, foods, today, onDone }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Food | null>(null);
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [fieldKey, setFieldKey] = useState(0);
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

  const add = async (): Promise<void> => {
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
    setError(null);
    onDone(fill(t("shop.addFoodDone"), { name: picked.name }));
    setPicked(null);
    setQuantity(null);
    setSearch("");
    setFieldKey((k) => k + 1);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("shop.addFood")}>
      <h3 className={styles["formTitle"]}>{t("shop.addFood")}</h3>
      <Field
        label={t("shop.addFoodSearch")}
        type="search"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPicked(null);
        }}
      />
      {text !== "" && matches.length === 0 && <p className={styles["note"]}>{t("shop.addFoodNone")}</p>}
      {matches.length > 0 && (
        <div className={styles["choices"]}>
          {matches.map((food) => (
            <Chip key={food.id} selected={picked?.id === food.id} onToggle={(selected) => setPicked(selected ? food : null)}>
              {food.name}
            </Chip>
          ))}
        </div>
      )}
      {picked !== null && (
        <QuantityField
          key={`${picked.id}-${String(fieldKey)}`}
          label={t("shop.addFoodAmount")}
          unitLabel={t("shop.addFoodUnit")}
          units={unitsFor(picked)}
          unitName={(u) => format.unit(u)}
          messages={{ negative: t("shop.negative"), notANumber: t("shop.notANumber"), incompatible: t("shop.incompatible") }}
          decimalSeparator={locale === "it" ? "," : "."}
          onChange={(value) => setQuantity(value)}
        />
      )}
      <ActionBar
        secondary={
          <Button variant="tonal" busy={saving} onClick={() => void add()}>
            {t("shop.addFoodButton")}
          </Button>
        }
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Quick add of something that is not food, with an optional expected price. */
function AddExtra({ ctx, onDone }: Pick<Props, "ctx" | "onDone">) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = async (): Promise<void> => {
    const money = parseEuro(price);
    if (money === "invalid") {
      setError(t("shop.addExtraInvalidPrice"));
      return;
    }
    setSaving(true);
    const added = await addExtra(ctx, name, money);
    setSaving(false);
    if (!added.ok) {
      setError(added.error === "invalid-name" ? t("shop.addExtraInvalidName") : fill(t("shop.failed"), { reason: added.error }));
      return;
    }
    setError(null);
    onDone(fill(t("shop.addExtraDone"), { name: added.value.name }));
    setName("");
    setPrice("");
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("shop.addExtra")}>
      <h3 className={styles["formTitle"]}>{t("shop.addExtra")}</h3>
      <Field label={t("shop.addExtraName")} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      <Field label={t("shop.addExtraPrice")} hint={t("shop.addExtraPriceHint")} inputMode="decimal" autoComplete="off" value={price} onChange={(event) => setPrice(event.target.value)} />
      <ActionBar
        secondary={
          <Button variant="tonal" busy={saving} onClick={() => void add()}>
            {t("shop.addExtraButton")}
          </Button>
        }
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function AddToList(props: Props) {
  return (
    <>
      <AddFood {...props} />
      <AddExtra ctx={props.ctx} onDone={props.onDone} />
    </>
  );
}
