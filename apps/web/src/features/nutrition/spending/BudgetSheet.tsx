import { putRecord, removeRecord, SPENDING_SETTINGS_COLLECTION, SPENDING_SETTINGS_ID, spendBudgetToData, type DataContext } from "@sinew/data";
import { createSpendBudget, minorUnitsPerMajor, type BudgetPeriod, type SpendBudget } from "@sinew/domain";
import { ActionBar, Button, Field, SegmentedControl, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill } from "../../pantry/format";
import { parseEuro } from "../../shopping/money-input";
import styles from "../Nutrition.module.css";
import { SPENDING_MESSAGES } from "./messages";

const KEY = { collection: SPENDING_SETTINGS_COLLECTION, id: SPENDING_SETTINGS_ID } as const;

/** Writes the budget, or removes the record when there is none. Resolves with the reason when it did not work. */
export async function writeBudget(ctx: DataContext, budget: SpendBudget | null): Promise<string | null> {
  const written = budget === null ? await removeRecord(ctx, KEY) : await putRecord(ctx, KEY, spendBudgetToData(budget));
  if (written.ok) return null;
  return written.error.code === "invalid-record" ? written.error.reason : written.error.code;
}

interface Props {
  readonly ctx: DataContext;
  readonly budget: SpendBudget | null;
  readonly every: BudgetPeriod;
  readonly onClose: () => void;
  /** Said on the screen below, with the budget there was before, so it can be put back. */
  readonly onDone: (text: string, previous: SpendBudget | null) => void;
}

export function BudgetSheet({ ctx, budget, every, onClose, onDone }: Props) {
  const t = useCatalog(SPENDING_MESSAGES);
  const { locale } = useLocale();
  const [period, setPeriod] = useState<BudgetPeriod>(budget?.every ?? every);
  const [amount, setAmount] = useState(() => {
    if (budget === null) return "";
    const plain = (budget.amount.minor / minorUnitsPerMajor(budget.amount.currency)).toFixed(2).replace(/\.00$/, "");
    return locale === "it" ? plain.replace(".", ",") : plain;
  });
  const [error, setError] = useState<string | null>(null);

  const write = async (next: SpendBudget | null, text: string): Promise<void> => {
    const failed = await writeBudget(ctx, next);
    if (failed !== null) {
      setError(fill(t("spend.writeFailed"), { reason: failed }));
      return;
    }
    onDone(text, budget);
    onClose();
  };
  const save = async (): Promise<void> => {
    const money = parseEuro(amount);
    const made = money === null || money === "invalid" ? null : createSpendBudget(period, money);
    if (made === null || !made.ok) {
      setError(t("spend.budgetInvalid"));
      return;
    }
    await write(made.value, t("spend.budgetSaved"));
  };

  return (
    <Sheet
      title={t("spend.budgetTitle")}
      closeLabel={t("spend.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("spend.budgetTitle")}
          primary={<Button onClick={() => void save()}>{t("spend.budgetSave")}</Button>}
          {...(budget === null
            ? {}
            : {
                destructive: (
                  <Button variant="danger" onClick={() => void write(null, t("spend.budgetRemoved"))}>
                    {t("spend.budgetRemove")}
                  </Button>
                ),
              })}
        />
      }
    >
      <form
        className={styles["stack"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <SegmentedControl
          layout="fill"
          label={t("spend.budgetEvery")}
          value={period}
          options={[
            { value: "week", label: t("spend.week") },
            { value: "month", label: t("spend.month") },
          ]}
          onChange={setPeriod}
        />
        <Field
          label={t("spend.budgetAmount")}
          name="budget"
          inputMode="decimal"
          autoComplete="off"
          hint={t("spend.budgetHint")}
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
