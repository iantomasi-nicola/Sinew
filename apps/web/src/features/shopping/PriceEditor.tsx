import type { Food, Price, Unit } from "@sinew/domain";
import { ActionBar, Button, Field } from "@sinew/ui";
import { useId, useState } from "react";
import type { DataContext } from "@sinew/data";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "../pantry/format";
import type { IsoDate } from "@sinew/domain";
import { savePrice } from "./actions";
import { SHOPPING_MESSAGES } from "./messages";
import { parseEuro } from "./money-input";
import styles from "./Shopping.module.css";

/** The units a price can refer to: the food's own basis (kg or l), plus piece and pack when the food declares their size. */
function referenceUnits(food: Food): readonly [Unit, ...Unit[]] {
  const own: Unit = food.basis === "g" ? "kg" : "l";
  return [own, ...(food.pieceSize === null ? [] : (["piece"] as const)), ...(food.packSize === null ? [] : (["pack"] as const))];
}

/** Set the price of a food. A price typed here is the person's own: it is never replaced by an estimate. */
export function PriceEditor({ ctx, food, price, today }: { readonly ctx: DataContext; readonly food: Food; readonly price: Price | undefined; readonly today: IsoDate }) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const format = useFormat();
  const units = referenceUnits(food);
  const [text, setText] = useState("");
  const [per, setPer] = useState<Unit>(food.packSize !== null ? "pack" : units[0]);
  const [message, setMessage] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const selectId = useId();

  const save = async (): Promise<void> => {
    const money = parseEuro(text);
    if (money === null || money === "invalid") {
      setMessage({ error: true, text: t("shop.priceInvalid") });
      return;
    }
    setSaving(true);
    const saved = await savePrice(ctx, food, money, per, today);
    setSaving(false);
    if (!saved.ok) {
      setMessage({ error: true, text: fill(t("shop.failed"), { reason: saved.error }) });
      return;
    }
    setText("");
    setMessage({ error: false, text: t("shop.priceSaved") });
  };

  return (
    <div className={styles["editor"]}>
      {price !== undefined && (
        <p className={styles["note"]}>
          {fill(t("shop.priceCurrent"), {
            price: format.money(price.money),
            per: perText(t, price.per.unit),
            source: t(`shop.priceSource.${price.source}`),
          })}
        </p>
      )}
      <Field label={t("shop.priceLabel")} hint={t("shop.priceHint")} inputMode="decimal" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
      <div className={styles["selectRow"]}>
        <label htmlFor={selectId}>{t("shop.priceUnit")}</label>
        <select id={selectId} className={styles["select"]} value={per} onChange={(event) => setPer(units.find((u) => u === event.target.value) ?? units[0])}>
          {units.map((u) => (
            <option key={u} value={u}>
              {perText(t, u)}
            </option>
          ))}
        </select>
      </div>
      <ActionBar
        secondary={
          <Button variant="tonal" busy={saving} onClick={() => void save()}>
            {t("shop.priceSave")}
          </Button>
        }
      />
      {message !== null && (
        <p className={message.error ? styles["error"] : styles["note"]} role={message.error ? "alert" : "status"}>
          {message.text}
        </p>
      )}
    </div>
  );
}

function perText(t: (key: "shop.perUnit.kg" | "shop.perUnit.l" | "shop.perUnit.piece" | "shop.perUnit.pack") => string, unit: Unit): string {
  if (unit === "kg" || unit === "g") return t("shop.perUnit.kg");
  if (unit === "l" || unit === "ml") return t("shop.perUnit.l");
  return t(unit === "piece" ? "shop.perUnit.piece" : "shop.perUnit.pack");
}
