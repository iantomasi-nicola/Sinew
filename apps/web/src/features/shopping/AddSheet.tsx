import type { DataContext } from "@sinew/data";
import type { Food, IsoDate, Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, QuantityField, SegmentedControl, Section, Sheet } from "@sinew/ui";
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

type Kind = "food" | "extra";

interface Props {
  readonly ctx: DataContext;
  readonly foods: ReadonlyMap<string, Food>;
  readonly today: IsoDate;
  /** Tells the screen what was added, so it can say so in one place. */
  readonly onDone: (text: string) => void;
  readonly onClose: () => void;
}

/**
 * «Add to the list»: a food with a quantity (the list itself is derived, so this only writes a wish) or something that is not food, with
 * an optional expected price. One sheet, one choice at the top, one filled button that says what will be added.
 */
export function AddSheet({ ctx, foods, today, onDone, onClose }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const [kind, setKind] = useState<Kind>("food");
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

  return (
    <Sheet
      title={t("shop.add")}
      closeLabel={t("shop.close")}
      onClose={onClose}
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
        <Section flush title={t("shop.addFood")}>
          <div className={styles["stack"]}>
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
                key={picked.id}
                label={t("shop.addFoodAmount")}
                unitLabel={t("shop.addFoodUnit")}
                units={unitsFor(picked)}
                unitName={(u) => format.unit(u)}
                messages={{ negative: t("shop.negative"), notANumber: t("shop.notANumber"), incompatible: t("shop.incompatible") }}
                decimalSeparator={locale === "it" ? "," : "."}
                onChange={(value) => setQuantity(value)}
              />
            )}
          </div>
        </Section>
      ) : (
        <Section flush title={t("shop.addExtra")}>
          <div className={styles["stack"]}>
            <Field label={t("shop.addExtraName")} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
            <Field label={t("shop.addExtraPrice")} hint={t("shop.addExtraPriceHint")} inputMode="decimal" autoComplete="off" value={price} onChange={(event) => setPrice(event.target.value)} />
            <Field label={t("shop.addExtraRepeat")} hint={t("shop.addExtraRepeatHint")} inputMode="numeric" autoComplete="off" value={repeat} onChange={(event) => setRepeat(event.target.value)} />
          </div>
        </Section>
      )}
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
