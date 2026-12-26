import { createQuantity, isIsoDate, type Food, type IsoDate, type Quantity, type StockMovement } from "@sinew/domain";
import { DateField, ActionBar, Button, Facts, QuantityField, Sheet } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import type { DataContext } from "@sinew/data";
import { useState, type KeyboardEvent } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { movementForEntry, recordMovement, type EntryError, type EntryMode } from "./actions";
import { fill, useFormat } from "./format";
import type { FoodState } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { unitsFor } from "./units";

interface Props {
  readonly ctx: DataContext;
  readonly food: Food;
  readonly state: FoodState;
  readonly mode: EntryMode;
  readonly today: StockMovement["day"];
  readonly onClose: () => void;
  /** Said once, on the screen below, after the sheet has closed. */
  readonly onSaved: (text: string) => void;
}

/**
 * One thing that happened to a food at home («I counted», «I bought», «I used», waste), in a sheet: the amount, with what it does to the stock
 * said in a line under it, and one filled button that says the action. It always writes a movement of the ledger, never a number.
 */
export function EntrySheet({ ctx, food, state, mode, today, onClose, onSaved }: Props) {
  const t = useCatalog(PANTRY_MESSAGES);
  const format = useFormat();
  const dateFormat = useDateFieldFormat();
  const { locale } = useLocale();
  // What is bought in packs starts as one pack (the usual case); every other entry starts empty: an amount nobody typed is not invented.
  const [start] = useState<Quantity | null>(() => {
    const one = mode === "bought" && food.packSize !== null ? createQuantity(1, "pack") : null;
    return one !== null && one.ok ? one.value : null;
  });
  const [typed, setTyped] = useState<Quantity | null>(start);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [expires, setExpires] = useState("");

  const save = async (): Promise<void> => {
    if (typed === null) {
      setError(t("entry.needQuantity"));
      return;
    }
    const expiresOn: IsoDate | undefined = mode === "bought" && isIsoDate(expires) ? expires : undefined;
    const movement = movementForEntry(mode, food, state.available, typed, ctx.newId(), today, expiresOn);
    if (!movement.ok) {
      const reason: EntryError = movement.error;
      setError(t(`entry.${reason}`));
      return;
    }
    if (movement.value === null) {
      setError(t("entry.nochange"));
      return;
    }
    setSaving(true);
    const written = await recordMovement(ctx, movement.value);
    setSaving(false);
    if (!written.ok) {
      setError(fill(t("entry.failed"), { reason: written.error }));
      return;
    }
    onSaved(t(`entry.saved.${mode}`));
    onClose();
  };

  /** Enter saves, except on a button or the unit list, where it has its own job. */
  const onEnter = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Enter" || saving || event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement) return;
    event.preventDefault();
    void save();
  };

  return (
    <Sheet
      focusField
      title={t(`entry.${mode}`)}
      subtitle={food.name}
      closeLabel={t("entry.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t(`entry.${mode}`)}
          primary={
            <Button busy={saving} onClick={() => void save()}>
              {t(`entry.do.${mode}`)}
            </Button>
          }
        />
      }
    >
      <Facts layout="grid" items={[{ label: t("pantry.stock"), value: format.quantity(state.available) }]} />
      <div className={styles["stack"]} onKeyDown={onEnter}>
        <QuantityField
          label={t("entry.amount")}
          unitLabel={t("entry.unit")}
          units={unitsFor(food)}
          unitName={(u) => format.unit(u)}
          messages={{ negative: t("entry.negative"), notANumber: t("entry.notANumber"), incompatible: t("entry.incompatible") }}
          decimalSeparator={locale === "it" ? "," : "."}
          hint={t(`entry.${mode}Hint`)}
          defaultValue={start}
          onChange={(value) => setTyped(value)}
        />
        {mode === "bought" && <DateField label={t("entry.expires")} hint={t("entry.expiresHint")} format={dateFormat} today={today} value={expires} onChange={setExpires} />}
        {error !== null && (
          <p className={styles["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
