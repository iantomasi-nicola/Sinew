import type { DataContext } from "@sinew/data";
import { createQuantity, type Food, type IsoDate, type PlannedConsumption, type Price, type Quantity, type ShoppingRow, type Unit } from "@sinew/domain";
import { ActionBar, Badge, Button, buttonClassName, ConfirmAction, Field, ProvenanceBadge, QuantityField, Section, SegmentedControl, Sheet } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import { removeWishes, savePrice } from "./actions";
import { SHOPPING_MESSAGES, type ShoppingKey } from "./messages";
import { parseEuro } from "./money-input";
import { actualPurchase, type ActualPurchase, type PurchaseError } from "./purchase";
import styles from "./Shopping.module.css";

interface Props {
  readonly ctx: DataContext;
  readonly food: Food;
  readonly row: ShoppingRow;
  readonly price: Price | undefined;
  readonly today: IsoDate;
  /** What was added by hand for this food (it can be taken off from here). */
  readonly wishes: readonly PlannedConsumption[];
  readonly onClose: () => void;
  /** Where «Replace with…» opens. */
  readonly replaceHref: string;
  /** Writes the purchase; resolves with the reason when it did not work. */
  readonly onBuy: (actual: ActualPurchase) => Promise<string | null>;
  readonly onRemoved: () => void;
}

/** What the list proposes, as the person would count it: whole packs when the food has them, else the exact quantity. */
function proposal(row: ShoppingRow): Quantity {
  if (row.purchase.packs !== null) {
    const packs = createQuantity(row.purchase.packs, "pack");
    if (packs.ok) return packs.value;
  }
  return row.purchase.quantity;
}

/** The units a price can refer to: the food's own basis (kg or l), plus piece and pack when the food declares their size. */
function referenceUnits(food: Food): readonly [Unit, ...Unit[]] {
  const own: Unit = food.basis === "g" ? "kg" : "l";
  return [own, ...(food.pieceSize === null ? [] : (["piece"] as const)), ...(food.packSize === null ? [] : (["pack"] as const))];
}

function perText(t: (key: ShoppingKey) => string, unit: Unit): string {
  if (unit === "kg" || unit === "g") return t("shop.perUnit.kg");
  if (unit === "l" || unit === "ml") return t("shop.perUnit.l");
  return t(unit === "piece" ? "shop.perUnit.piece" : "shop.perUnit.pack");
}

/**
 * One row of the list, in a sheet: what was really bought (it starts from the list's own proposal, so correcting one number is enough)
 * and the price of the food. The filled button registers the purchase; the tonal one saves the price (an entered price is the person's own
 * and is never replaced by an estimate). What was added by hand is taken off apart, behind a confirmation.
 */
export function RowSheet({ ctx, food, row, price, today, wishes, onClose, replaceHref, onBuy, onRemoved }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const start = proposal(row);
  const [typed, setTyped] = useState<{ readonly value: Quantity | null; readonly status: "empty" | "valid" | "invalid" }>({ value: start, status: "valid" });
  const [paidText, setPaidText] = useState("");
  const [priceText, setPriceText] = useState("");
  const units = referenceUnits(food);
  const [per, setPer] = useState<Unit>(food.packSize !== null ? "pack" : units[0]);
  const [error, setError] = useState<string | null>(null);
  const [priceMessage, setPriceMessage] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingPrice, setSavingPrice] = useState(false);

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
    if (failed === null) onClose();
  };

  const saveThePrice = async (): Promise<void> => {
    const money = parseEuro(priceText);
    if (money === null || money === "invalid") {
      setPriceMessage({ error: true, text: t("shop.priceInvalid") });
      return;
    }
    setSavingPrice(true);
    const saved = await savePrice(ctx, food, money, per, today);
    setSavingPrice(false);
    if (!saved.ok) {
      setPriceMessage({ error: true, text: fill(t("shop.failed"), { reason: saved.error }) });
      return;
    }
    setPriceText("");
    setPriceMessage({ error: false, text: t("shop.priceSaved") });
  };

  const packs = row.purchase.packs;
  const amount = packs === null ? format.quantity(row.purchase.quantity) : fill(t("shop.packs"), { packs: `${format.number(packs)} ${format.unit("pack", packs)}`, quantity: format.quantity(row.purchase.quantity) });

  return (
    <Sheet
      title={food.name}
      subtitle={amount}
      {...(wishes.length > 0 ? { meta: <Badge>{t("shop.manual")}</Badge> } : {})}
      closeLabel={t("shop.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={food.name}
          secondary={
            <Button variant="tonal" busy={savingPrice} disabled={priceText.trim() === ""} onClick={() => void saveThePrice()}>
              {t("shop.priceSave")}
            </Button>
          }
          primary={
            <Button busy={saving} onClick={() => void submit()}>
              {t("shop.actualSave")}
            </Button>
          }
        />
      }
    >
      <p className={styles["note"]}>{row.covered.amount > 0 ? fill(t("shop.why"), { needed: format.quantity(row.needed), covered: format.quantity(row.covered) }) : fill(t("shop.whyNone"), { needed: format.quantity(row.needed) })}</p>
      <Section flush title={t("shop.actualTitle")}>
        <div className={styles["stack"]}>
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
          {error !== null && (
            <p className={styles["error"]} role="alert">
              {error}
            </p>
          )}
        </div>
      </Section>
      <Section flush title={t("shop.priceTitle")} {...(price === undefined ? {} : { meta: <ProvenanceBadge provenance={price.source === "ai-estimate" ? "estimated" : "measured"} label={t(`shop.priceSource.${price.source}`)} /> })}>
        <div className={styles["stack"]}>
          {price !== undefined && <p className={styles["note"]}>{fill(t("shop.priceCurrent"), { price: format.money(price.money), per: perText(t, price.per.unit) })}</p>}
          <Field label={t("shop.priceLabel")} hint={t("shop.priceHint")} inputMode="decimal" autoComplete="off" value={priceText} onChange={(event) => setPriceText(event.target.value)} />
          <SegmentedControl layout="fill" label={t("shop.priceUnit")} value={per} options={units.map((u) => ({ value: u, label: perText(t, u) }))} onChange={setPer} />
          {priceMessage !== null && (
            <p className={priceMessage.error ? styles["error"] : styles["note"]} role={priceMessage.error ? "alert" : "status"}>
              {priceMessage.text}
            </p>
          )}
        </div>
      </Section>
      <Section flush title={t("sub.action")}>
        <div>
          <Link className={buttonClassName("tonal")} to={replaceHref}>
            {t("sub.action")}
          </Link>
        </div>
      </Section>
      {wishes.length > 0 && (
        <Section flush title={t("shop.removal")}>
          <div>
            <ConfirmAction
              label={t("shop.removeManual")}
              prompt={fill(t("shop.removeAsk"), { name: food.name })}
              confirmLabel={t("shop.removeConfirm")}
              cancelLabel={t("shop.keep")}
              onConfirm={() =>
                void (async () => {
                  const removed = await removeWishes(ctx, wishes);
                  if (removed.ok) {
                    onRemoved();
                    onClose();
                  }
                })()
              }
            />
          </div>
        </Section>
      )}
    </Sheet>
  );
}
