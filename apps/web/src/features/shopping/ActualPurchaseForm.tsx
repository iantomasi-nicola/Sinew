import { createQuantity, type Food, type Quantity, type ShoppingRow } from "@sinew/domain";
import { ActionBar, Button, Field, QuantityField } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { useFormat } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import { SHOPPING_MESSAGES } from "./messages";
import { parseEuro } from "./money-input";
import { actualPurchase, type ActualPurchase, type PurchaseError } from "./purchase";
import styles from "./Shopping.module.css";

interface Props {
  readonly food: Food;
  readonly row: ShoppingRow;
  /** Writes the purchase; resolves with the reason when it did not work. */
  readonly onBuy: (actual: ActualPurchase) => Promise<string | null>;
}

/** What the list proposes, as the person would count it: whole packs when the food has them, else the exact quantity. */
function proposal(row: ShoppingRow): Quantity {
  if (row.purchase.packs !== null) {
    const packs = createQuantity(row.purchase.packs, "pack");
    if (packs.ok) return packs.value;
  }
  return row.purchase.quantity;
}

/**
 * «I bought something else»: the quantity really bought (more packs, less than the list) and the total paid. It starts
 * from the list's own proposal, so correcting one number is enough. The price paid becomes the food's price, entered by the person.
 */
export function ActualPurchaseForm({ food, row, onBuy }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const start = proposal(row);
  const [typed, setTyped] = useState<{ readonly value: Quantity | null; readonly status: "empty" | "valid" | "invalid" }>({ value: start, status: "valid" });
  const [paidText, setPaidText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (): Promise<void> => {
    if (typed.status !== "valid") {
      setError(t("shop.actualNeedQuantity"));
      return;
    }
    const paid = parseEuro(paidText);
    if (paid === "invalid") {
      setError(t("shop.priceInvalid"));
      return;
    }
    const actual = actualPurchase(food, row, typed.value, paid);
    if (!actual.ok) {
      const reason: PurchaseError = actual.error;
      setError(t(`shop.actual.${reason}`));
      return;
    }
    setSaving(true);
    const failed = await onBuy(actual.value);
    setSaving(false);
    setError(failed);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("shop.actualTitle")}>
      <h3 className={styles["formTitle"]}>{t("shop.actualTitle")}</h3>
      <QuantityField
        label={t("shop.actualQuantity")}
        unitLabel={t("shop.addFoodUnit")}
        units={unitsFor(food)}
        unitName={(u) => format.unit(u)}
        messages={{ negative: t("shop.negative"), notANumber: t("shop.notANumber"), incompatible: t("shop.incompatible") }}
        decimalSeparator={locale === "it" ? "," : "."}
        defaultValue={start}
        hint={t("shop.actualQuantityHint")}
        onChange={(value, status) => setTyped({ value, status })}
      />
      <Field label={t("shop.actualPaid")} hint={t("shop.actualPaidHint")} inputMode="decimal" autoComplete="off" value={paidText} onChange={(event) => setPaidText(event.target.value)} />
      <ActionBar
        secondary={
          <Button variant="tonal" busy={saving} onClick={() => void submit()}>
            {t("shop.actualSave")}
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
