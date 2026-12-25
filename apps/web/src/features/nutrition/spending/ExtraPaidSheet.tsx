import { extraPurchaseToData, putRecord, type DataContext, type ExtraPurchase } from "@sinew/data";
import { minorUnitsPerMajor } from "@sinew/domain";
import { ActionBar, Button, Field, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill } from "../../pantry/format";
import { parseEuro } from "../../shopping/money-input";
import styles from "../Nutrition.module.css";
import { SPENDING_MESSAGES } from "./messages";

interface Props {
  readonly ctx: DataContext;
  readonly purchase: ExtraPurchase;
  readonly name: string;
  readonly onClose: () => void;
  /** Said on the screen below, with the purchase as it was, so it can be put back. */
  readonly onDone: (text: string, previous: ExtraPurchase) => void;
}

/** The amount paid for one purchase of an extra: typed by the person, so it is marked as typed. Empty takes the amount away. */
export function ExtraPaidSheet({ ctx, purchase, name, onClose, onDone }: Props) {
  const t = useCatalog(SPENDING_MESSAGES);
  const { locale } = useLocale();
  const [amount, setAmount] = useState(() => {
    if (purchase.paid === undefined) return "";
    const plain = (purchase.paid.minor / minorUnitsPerMajor(purchase.paid.currency)).toFixed(2).replace(/\.00$/, "");
    return locale === "it" ? plain.replace(".", ",") : plain;
  });
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const money = parseEuro(amount);
    if (money === "invalid") return setError(t("spend.extraInvalid"));
    const { paid: _paid, paidSource: _source, ...rest } = purchase;
    void _paid;
    void _source;
    const next: ExtraPurchase = money === null ? rest : { ...rest, paid: money, paidSource: "typed" };
    const written = await putRecord(ctx, { collection: "extra_purchases", id: purchase.id }, extraPurchaseToData(next));
    if (!written.ok) return setError(t("spend.writeFailed"));
    onDone(t("spend.extraSaved"), purchase);
    onClose();
  };

  return (
    <Sheet title={t("spend.extraTitle")} closeLabel={t("spend.close")} onClose={onClose} actions={<ActionBar label={t("spend.extraTitle")} primary={<Button onClick={() => void save()}>{t("spend.extraSave")}</Button>} />}>
      <form
        className={styles["stack"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field
          label={fill(t("spend.extraAmount"), { name })}
          name="paid"
          inputMode="decimal"
          autoComplete="off"
          hint={t("spend.extraHint")}
          {...(error === null ? {} : { error })}
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            setError(null);
          }}
        />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
