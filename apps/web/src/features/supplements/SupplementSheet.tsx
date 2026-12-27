import type { DataContext } from "@sinew/data";
import { countStock, isSupplementTime, SUPPLEMENT_MAX_STOCK, SUPPLEMENT_MEAL_TOKENS, type IsoDate, type Supplement, type SupplementError, type SupplementIntake } from "@sinew/domain";
import { ActionBar, Button, Chip, ConfirmAction, DayStrip, Field, Sheet, Switch, TimeField } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { removeSupplement, saveSupplement } from "./actions";
import { buildSupplement, EMPTY_VALUES, toggled, valuesFor, type FormValues } from "./form";
import { SUPPLEMENT_MESSAGES, type SupplementKey } from "./messages";
import styles from "./Supplements.module.css";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
const ERROR_KEYS: Readonly<Partial<Record<SupplementError, SupplementKey>>> = {
  "invalid-name": "sup.error.invalid-name",
  "invalid-dose": "sup.error.invalid-dose",
  "invalid-times": "sup.error.invalid-times",
  "invalid-days": "sup.error.invalid-days",
  "invalid-stock": "sup.error.invalid-stock",
  "invalid-since": "sup.error.invalid-since",
};

interface Props {
  readonly ctx: DataContext;
  /** The supplement being edited; `null` creates a new one. */
  readonly supplement: Supplement | null;
  readonly today: IsoDate;
  /** Every tick: the stock typed here is counted today, with the doses already taken today left out of it. */
  readonly intakes: readonly SupplementIntake[];
  readonly onClose: () => void;
  /** Said once, on the screen below, after the sheet has closed; a deletion hands over what it removed so the screen can offer «Undo». */
  readonly onDone: (text: string, removed?: Supplement) => void;
}

/**
 * One supplement in a sheet (its own address, so Back closes it): name, dose, the times, the days, the stock, with food, active and the
 * start day. All the fields are in view, compact: it is a form used now and then, not a wizard. Deleting takes two steps and keeps the past ticks.
 */
export function SupplementSheet({ ctx, supplement, today, intakes, onClose, onDone }: Props) {
  const t = useCatalog(SUPPLEMENT_MESSAGES);
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [values, setValues] = useState<FormValues>(() => (supplement === null ? { ...EMPTY_VALUES, since: today } : valuesFor(supplement)));
  const [clock, setClock] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const edit = (patch: Partial<FormValues>): void => {
    setValues((current) => ({ ...current, ...patch }));
    setError(null);
  };
  const clocks = values.times.filter((x) => !(SUPPLEMENT_MEAL_TOKENS as readonly string[]).includes(x));

  const save = async (): Promise<void> => {
    const built = buildSupplement(values, supplement?.id ?? ctx.newId());
    if (!built.ok) {
      setError(t(ERROR_KEYS[built.error] ?? "sup.error.generic"));
      return;
    }
    setSaving(true);
    const counted = built.value.stock === undefined ? built.value : { ...built.value, ...countStock(built.value.stock, today, intakes.filter((i) => i.supplementId === built.value.id)) };
    const written = await saveSupplement(ctx, counted);
    setSaving(false);
    if (!written.ok) {
      setError(fill(t("sup.failedWrite"), { reason: written.error }));
      return;
    }
    onDone(t(supplement === null ? "sup.created" : "sup.saved"));
    onClose();
  };

  const remove = async (target: Supplement): Promise<void> => {
    const removed = await removeSupplement(ctx, target.id);
    if (!removed.ok) {
      setError(fill(t("sup.failedWrite"), { reason: removed.error }));
      return;
    }
    onDone(t("sup.deleted"), target);
    onClose();
  };

  const addClock = (): void => {
    if (clock !== "" && isSupplementTime(clock)) edit({ times: values.times.includes(clock) ? values.times : [...values.times, clock] });
    setClock("");
  };

  return (
    <Sheet
      title={t(supplement === null ? "sup.sheet.new" : "sup.sheet.edit")}
      {...(supplement === null ? {} : { subtitle: supplement.name })}
      closeLabel={t("sup.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t(supplement === null ? "sup.sheet.new" : "sup.sheet.edit")}
          primary={
            <Button busy={saving} onClick={() => void save()}>
              {t(supplement === null ? "sup.create" : "sup.save")}
            </Button>
          }
        />
      }
    >
      <form
        className={styles["form"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label={t("sup.name")} name="name" autoComplete="off" value={values.name} onChange={(event) => edit({ name: event.target.value })} />
        <Field label={t("sup.dose")} name="dose" autoComplete="off" hint={t("sup.doseHint")} value={values.dose} onChange={(event) => edit({ dose: event.target.value })} />

        <fieldset className={styles["group"]}>
          <legend className={styles["legend"]}>{t("sup.times")}</legend>
          <p className={styles["hint"]}>{t("sup.timesHint")}</p>
          <div className={styles["chips"]}>
            {SUPPLEMENT_MEAL_TOKENS.map((token) => (
              <Chip key={token} selected={values.times.includes(token)} onToggle={() => edit({ times: toggled(values.times, token) })}>
                {t(`sup.slot.${token}`)}
              </Chip>
            ))}
            {clocks.map((time) => (
              <Chip key={time} selected onToggle={() => edit({ times: toggled(values.times, time) })}>
                {time}
              </Chip>
            ))}
          </div>
          <TimeField
            label={t("sup.clockAdd")}
            name="clock"
            value={clock}
            onChange={setClock}
            invalid={t("sup.clockInvalid")}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addClock();
            }}
            action={
              <Button variant="tonal" disabled={clock === ""} onClick={addClock}>
                {t("sup.clockAddAction")}
              </Button>
            }
          />
        </fieldset>

        <fieldset className={styles["group"]}>
          <legend className={styles["legend"]}>{t("sup.days")}</legend>
          <p className={styles["hint"]}>{t("sup.daysHint")}</p>
          <div className={styles["chips"]}>
            {WEEKDAYS.map((day) => (
              <Chip key={day} selected={values.days.includes(day)} onToggle={() => edit({ days: toggled(values.days, day) })}>
                {t(`sup.day.${day}`)}
              </Chip>
            ))}
          </div>
        </fieldset>

        <Field
          label={t("sup.stockField")}
          name="stock"
          inputMode="numeric"
          autoComplete="off"
          hint={t("sup.stockHint")}
          maxLength={String(SUPPLEMENT_MAX_STOCK).length}
          value={values.stock}
          onChange={(event) => edit({ stock: event.target.value })}
        />
        <div className={styles["switches"]}>
          <Switch checked={values.withFood} onChange={(withFood) => edit({ withFood })}>
            {t("sup.withFoodField")}
          </Switch>
          <Switch checked={values.active} onChange={(active) => edit({ active })}>
            {t("sup.activeField")}
          </Switch>
        </div>

        <div className={styles["since"]}>
          <DayStrip format={dayStrip} label={t("sup.sinceField")} anchor={values.since ?? today} value={values.since} onChange={(since) => edit({ since })} />
          {values.since === null ? (
            <p className={styles["hint"]}>{t("sup.sinceNone")}</p>
          ) : (
            <Button variant="text" onClick={() => edit({ since: null })}>
              {t("sup.sinceClear")}
            </Button>
          )}
        </div>

        {error !== null && (
          <p className={styles["error"]} role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>

      {supplement !== null && (
        <div className={styles["danger"]}>
          <ConfirmAction
            label={t("sup.delete")}
            prompt={fill(t("sup.deletePrompt"), { name: supplement.name })}
            confirmLabel={t("sup.deleteConfirm")}
            cancelLabel={t("sup.deleteCancel")}
            onConfirm={() => void remove(supplement)}
          />
        </div>
      )}
    </Sheet>
  );
}
