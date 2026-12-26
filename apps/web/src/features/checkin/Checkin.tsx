import { dailyStepsToData, dailyWellnessToData, putRecord, removeRecord, weighInToData, type Json } from "@sinew/data";
import { createDailyWellness, createWeighIn, isIsoDate, type DailySteps, type DailyWellness, type IsoDate, type WeighInSource } from "@sinew/domain";
import { ActionBar, Button, Card, DayStrip, Disclosure, ErrorState, Field, IconButton, List, ListItem, PageHeader, ProvenanceBadge, QuietRow, Section, Skeleton, Snackbar, Split, Switch } from "@sinew/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Icon } from "../../icons/Icon";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { SupplementsRow } from "../supplements/Row";
import { LifestyleRow } from "../lifestyle/Links";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { latestRow, NOTE_MAX, valuesFor, validate, WEIGHT_MAX_KG, WEIGHT_MIN_KG, type FieldError, type FormValues } from "./form";
import { fill, formatDay, formatNumber, parseDecimal, todayIso } from "./format";
import { CHECKIN_MESSAGES } from "./messages";
import { editableOn, readWeighIns, replacedIds, WEIGH_INS, type WeighInRow } from "./records";
import { CHECKIN_SKIPS, readSkips, skipToData, type SkippedDay } from "./skips";
import { buildWellness, keepsAHabit, planSteps, readSteps, readWellness, STEPS, stepWellness, wellnessValuesFor, WELLNESS, type TypedField, type WellnessErrors } from "./wellness";
import styles from "./Checkin.module.css";

/** A reading typed in the last this-many days makes the wellness section start open. */
const HABIT_DAYS = 3;

/** Rows shown before the rest folds into a closed section. */
const RECENT = 7;

/** What one undo puts back: a record as it was (`data`), or gone (`null`). A save can touch several records. */
interface UndoStep {
  readonly collection: string;
  readonly id: string;
  readonly data: Json | null;
}
type Undo = readonly UndoStep[];
type Notice = "saved" | "corrected" | "deleted" | "undone" | "failed" | "wellnessOnly" | "skipSaved" | "skipUndone";
type Errors = Readonly<Partial<Record<"day" | "weight" | "bodyFat" | "note", FieldError>>> & WellnessErrors & Readonly<{ steps?: "errSteps" }>;

/** Check-in: the weight of a day and what goes with it, in one tap when nothing changed since the last time. */
export function Checkin() {
  const t = useCatalog(CHECKIN_MESSAGES);
  return (
    <>
      <PageHeader title={t("checkin.title")} subtitle={t("checkin.lead")} />
      <WithRuntime>{(runtime) => <CheckinData runtime={runtime} />}</WithRuntime>
    </>
  );
}

function CheckinData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(CHECKIN_MESSAGES);
  const weighIns = useCollection(runtime, WEIGH_INS);
  const wellness = useCollection(runtime, WELLNESS);
  const steps = useCollection(runtime, STEPS);
  const skips = useCollection(runtime, CHECKIN_SKIPS);
  // `?date=` opens the form on that day (the calendar's «Add the check-in»); a day in the future or a bad value is ignored.
  const [params] = useSearchParams();
  const asked = params.get("date");
  const read = useMemo(() => (weighIns.status === "ready" ? readWeighIns(weighIns.records) : null), [weighIns]);
  const readW = useMemo(() => (wellness.status === "ready" ? readWellness(wellness.records) : null), [wellness]);
  const readS = useMemo(() => (steps.status === "ready" ? readSteps(steps.records) : null), [steps]);
  const readK = useMemo(() => (skips.status === "ready" ? readSkips(skips.records) : null), [skips]);
  if ([weighIns, wellness, steps, skips].some((s) => s.status === "failed")) return <ErrorState retry title={t("checkin.failedLoad")}>{t("checkin.failedLoadBody")}</ErrorState>;
  if (read === null || readW === null || readS === null || readK === null) return <Skeleton height="12rem" />;
  return (
    <CheckinForm
      runtime={runtime}
      rows={read.rows}
      wellness={readW.byDay}
      steps={readS}
      skips={readK.skips}
      rejected={read.rejected + readW.rejected + readK.rejected}
      {...(asked !== null && isIsoDate(asked) ? { startDay: asked } : {})}
    />
  );
}

interface FormState {
  readonly values: FormValues;
  /** The weight was filled in from the last weigh-in and not touched since. */
  readonly prefilled: boolean;
  /** The person typed in weight, fat or note: the form is a draft worth keeping. */
  readonly touched: boolean;
}

interface FormProps {
  readonly runtime: AppRuntime;
  readonly rows: readonly WeighInRow[];
  readonly wellness: ReadonlyMap<IsoDate, DailyWellness>;
  readonly steps: ReadonlyMap<IsoDate, DailySteps>;
  readonly skips: ReadonlyMap<IsoDate, SkippedDay>;
  /** The day the form opens on (from `?date=`), when it is not today. */
  readonly startDay?: IsoDate;
  readonly rejected: number;
}

function CheckinForm({ runtime, rows, wellness, steps: knownSteps, skips, rejected, startDay }: FormProps) {
  const t = useCatalog(CHECKIN_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const formRef = useRef<HTMLFormElement>(null);
  const [today] = useState<IsoDate>(() => todayIso(runtime.data.ctx.now()));
  const [restored, setRestored] = useState(false);
  const [form, setFormState] = useState<FormState>(() => {
    // A day asked for by address wins over an old draft of another day; a future day is not offered.
    const first = startDay !== undefined && startDay <= today ? startDay : null;
    const draft = first === null ? loadDraft() : null;
    if (draft !== null) return { values: draft, prefilled: false, touched: true };
    const opened = first ?? today;
    return { ...valuesFor(opened, rows, locale, wellnessValuesFor(wellness.get(opened), locale, knownSteps.get(opened))), touched: false };
  });
  // With a keyboard at hand the weight is where the cursor starts (nothing to tap); on a touch screen the keyboard would cover the form before the person chose to type.
  useEffect(() => {
    if (typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches) formRef.current?.querySelector<HTMLInputElement>('input[name="weight"]')?.focus({ preventScroll: true });
  }, []);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [busy, setBusy] = useState(false);
  // The draft is read once, when the screen opens; whether it was picked up is told once too.
  const [draftChecked] = useState(() => form.touched);
  const showRestored = draftChecked && !restored;

  const day = isIsoDate(form.values.day) ? form.values.day : null;
  const target = day === null ? undefined : editableOn(rows, day);
  const intervalsOnly = day !== null && target === undefined && rows.some((r) => r.weighIn.day === day && r.weighIn.source === "intervals");
  const replaced = useMemo(() => replacedIds(rows), [rows]);
  const history = useMemo(
    () => [...rows].sort((a, b) => (a.weighIn.day === b.weighIn.day ? (a.hlc < b.hlc ? 1 : -1) : a.weighIn.day < b.weighIn.day ? 1 : -1)),
    [rows],
  );

  function setForm(next: FormState): void {
    setFormState(next);
    if (next.touched) saveDraft(next.values);
    else clearDraft();
  }

  function reset(forDay: IsoDate, from: readonly WeighInRow[], w: ReadonlyMap<IsoDate, DailyWellness> = wellness, st: ReadonlyMap<IsoDate, DailySteps> = knownSteps): void {
    setForm({ ...valuesFor(forDay, from, locale, wellnessValuesFor(w.get(forDay), locale, st.get(forDay))), touched: false });
    setErrors({});
  }

  function edit(patch: Partial<FormValues>): void {
    setNotice(null);
    setErrors({});
    setForm({ values: { ...form.values, ...patch }, prefilled: false, touched: true });
  }

  function editWellness(field: TypedField | "steps", value: string): void {
    edit({ wellness: { ...form.values.wellness, [field]: value } });
  }

  function changeDay(next: string): void {
    setNotice(null);
    setErrors({});
    if (isIsoDate(next) && !form.touched) reset(next, rows);
    else setFormState({ ...form, values: { ...form.values, day: next } });
  }

  async function submit(): Promise<void> {
    const checked = validate(form.values, today);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    const c = checked.value;
    const before = wellness.get(c.day);
    const ctx = runtime.data.ctx;
    const wellnessId = before?.id ?? ctx.newId();
    const built = buildWellness(wellnessId, c.day, form.values.wellness, before);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }
    const stepsPlan = planSteps(c.day, form.values.wellness.steps, knownSteps.get(c.day), ctx.newId);
    if (stepsPlan.kind === "bad") {
      setErrors({ steps: "errSteps" });
      return;
    }
    const steps: UndoStep[] = [];
    setBusy(true);
    let failed = false;
    if (c.weightKg !== undefined) {
      const id = target?.weighIn.id ?? ctx.newId();
      // A weight typed over a scale reading is a typed weight; a note added to it does not change where the number came from.
      const source: WeighInSource = target !== undefined && target.weighIn.weightKg === c.weightKg ? target.weighIn.source : "manual";
      const made = createWeighIn({
        id,
        day: c.day,
        weightKg: c.weightKg,
        source,
        ...(c.bodyFatPercent === undefined ? {} : { bodyFatPercent: c.bodyFatPercent }),
        ...(c.note === undefined ? {} : { note: c.note }),
        ...(c.outOfProtocol === undefined ? {} : { outOfProtocol: c.outOfProtocol }),
      });
      const written = made.ok ? await putRecord(ctx, { collection: WEIGH_INS, id }, weighInToData(made.value)) : null;
      if (written === null || !written.ok) failed = true;
      else steps.push({ collection: WEIGH_INS, id, data: target === undefined ? null : weighInToData(target.weighIn) });
    }
    if (!failed && built.changed) {
      if (built.input === null) {
        if (before !== undefined) {
          const done = await removeRecord(ctx, { collection: WELLNESS, id: before.id });
          if (done.ok) steps.push({ collection: WELLNESS, id: before.id, data: dailyWellnessToData(before) });
          else failed = true;
        }
      } else {
        const made = createDailyWellness(built.input);
        const written = made.ok ? await putRecord(ctx, { collection: WELLNESS, id: wellnessId }, dailyWellnessToData(made.value)) : null;
        if (written === null || !written.ok) failed = true;
        else steps.push({ collection: WELLNESS, id: wellnessId, data: before === undefined ? null : dailyWellnessToData(before) });
      }
    }
    if (!failed && stepsPlan.kind !== "none") {
      const key = { collection: STEPS, id: stepsPlan.kind === "put" ? stepsPlan.data.id : stepsPlan.before.id };
      const before = knownSteps.get(c.day);
      const written = stepsPlan.kind === "put" ? await putRecord(ctx, key, dailyStepsToData(stepsPlan.data)) : await removeRecord(ctx, key);
      if (!written.ok) failed = true;
      else steps.push({ ...key, data: before?.source === "user" ? dailyStepsToData(before) : null });
    }
    // A day with something recorded is no longer a skipped day.
    const skipped = skips.get(c.day);
    if (!failed && skipped !== undefined && steps.length > 0) {
      const done = await removeRecord(ctx, { collection: CHECKIN_SKIPS, id: skipped.id });
      if (done.ok) steps.push({ collection: CHECKIN_SKIPS, id: skipped.id, data: skipToData(skipped.day) });
    }
    setBusy(false);
    if (failed) {
      setNotice("failed");
      return;
    }
    setUndo(steps);
    setNotice(c.weightKg === undefined ? "wellnessOnly" : target === undefined ? "saved" : "corrected");
    setRestored(true);
    setForm({ ...form, prefilled: false, touched: false });
  }

  async function remove(row: WeighInRow): Promise<void> {
    setBusy(true);
    const done = await removeRecord(runtime.data.ctx, { collection: WEIGH_INS, id: row.weighIn.id });
    setBusy(false);
    if (!done.ok) {
      setNotice("failed");
      return;
    }
    setUndo([{ collection: WEIGH_INS, id: row.weighIn.id, data: weighInToData(row.weighIn) }]);
    setNotice("deleted");
    if (row.weighIn.day === form.values.day) reset(row.weighIn.day, rows.filter((r) => r.weighIn.id !== row.weighIn.id));
  }

  async function undoLast(last: Undo): Promise<void> {
    setBusy(true);
    let ok = true;
    for (const step of last) {
      const key = { collection: step.collection, id: step.id };
      const done = step.data === null ? await removeRecord(runtime.data.ctx, key) : await putRecord(runtime.data.ctx, key, step.data);
      if (!done.ok) ok = false;
    }
    setBusy(false);
    setUndo(null);
    if (!ok) {
      setNotice("failed");
      return;
    }
    setNotice("undone");
    if (day !== null) {
      const store = runtime.data.store;
      reset(day, readWeighIns(await store.list(WEIGH_INS)).rows, readWellness(await store.list(WELLNESS)).byDay, readSteps(await store.list(STEPS)));
    }
  }

  async function setSkipped(on: boolean): Promise<void> {
    if (day === null) return;
    const ctx = runtime.data.ctx;
    const existing = skips.get(day);
    const id = existing?.id ?? ctx.newId();
    if (!on && existing === undefined) return;
    setBusy(true);
    const done = on ? await putRecord(ctx, { collection: CHECKIN_SKIPS, id }, skipToData(day)) : await removeRecord(ctx, { collection: CHECKIN_SKIPS, id });
    setBusy(false);
    if (!done.ok) {
      setNotice("failed");
      return;
    }
    setUndo([{ collection: CHECKIN_SKIPS, id, data: on ? null : skipToData(day) }]);
    setNotice(on ? "skipSaved" : "skipUndone");
  }

  function correct(row: WeighInRow): void {
    setNotice(null);
    reset(row.weighIn.day, rows);
    queueMicrotask(() => formRef.current?.querySelector<HTMLInputElement>('input[name="weight"]')?.focus());
  }

  const message = (key: FieldError | "errWellness" | "errSteps" | undefined): string | undefined => {
    if (key === undefined) return undefined;
    return fill(t(`checkin.${key}`), { min: WEIGHT_MIN_KG, max: key === "errNote" ? NOTE_MAX : WEIGHT_MAX_KG });
  };

  const dayWellness = day === null ? undefined : wellness.get(day);
  const deviceSteps = day === null ? undefined : knownSteps.get(day)?.source === "intervals" ? knownSteps.get(day) : undefined;
  // Someone who types sleep or heart rate every morning finds the section open; someone who does not keeps it closed.
  const habit = day !== null && keepsAHabit(wellness, day, HABIT_DAYS);
  const wellFilled = (["sleepMinutes", "restingHeartRate", "hrv", "waterMl", "steps"] as const).filter((f) => form.values.wellness[f].trim() !== "").length;
  const moreFilled = (["hrv", "waterMl"] as const).filter((f) => form.values.wellness[f].trim() !== "").length;
  /** Where a stored reading comes from, and what a device said when the person's own number differs. */
  const sourceHint = (field: TypedField): string | undefined => {
    const reading = dayWellness?.[field];
    if (reading === undefined) return undefined;
    const from = t(`checkin.src.${reading.source}`);
    if (reading.alternative === undefined) return from;
    const shown = field === "sleepMinutes" ? reading.alternative.value / 60 : reading.alternative.value;
    return `${from} · ${fill(t("checkin.alt"), { source: t(`checkin.src.${reading.alternative.source}`), value: formatNumber(shown, locale, 2) })}`;
  };
  /** The last value the person had for a field before this day: where an arrow key starts when the field is empty. */
  const lastValue = (field: TypedField): string | undefined => {
    let best: DailyWellness | undefined;
    for (const [d, entry] of wellness) if (day !== null && d < day && entry[field] !== undefined && (best === undefined || d > best.day)) best = entry;
    return best === undefined ? undefined : wellnessValuesFor(best, locale)[field];
  };
  /** Up and down arrows step a wellness field like the weight (the keyboard keeps its short path); a field with nothing to step from is left alone. */
  const stepField = (field: TypedField, direction: 1 | -1): void => {
    const next = stepWellness(field, form.values.wellness[field], direction, locale, lastValue(field));
    if (next !== null) editWellness(field, next);
  };
  const wellnessField = (field: TypedField, label: "checkin.sleep" | "checkin.restingHr" | "checkin.hrv" | "checkin.water", fixedHint?: string) => {
    const hint = sourceHint(field) ?? fixedHint;
    return (
      <Field
        label={t(label)}
        name={field}
        inputMode="decimal"
        enterKeyHint="next"
        autoComplete="off"
        value={form.values.wellness[field]}
        onChange={(event) => editWellness(field, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          stepField(field, event.key === "ArrowUp" ? 1 : -1);
        }}
        {...(field === "waterMl"
          ? {
              action: (
                <div className={styles["steps"]}>
                  <IconButton label={t("checkin.waterLess")} variant="tonal" tabIndex={-1} onClick={() => stepField(field, -1)}>
                    <Icon name="minus" />
                  </IconButton>
                  <IconButton label={t("checkin.waterMore")} variant="tonal" tabIndex={-1} onClick={() => stepField(field, 1)}>
                    <Icon name="plus" />
                  </IconButton>
                </div>
              ),
            }
          : {})}
        {...(errors[field] !== undefined ? { error: message(errors[field]) ?? "" } : hint !== undefined ? { hint } : {})}
      />
    );
  };

  /** One tap moves the weight by a tenth of a kilo, from what is typed or else from the last weigh-in. */
  function stepWeight(direction: 1 | -1): void {
    const base = parseDecimal(form.values.weight) ?? latestRow(rows)?.weighIn.weightKg;
    if (base === undefined) return;
    const next = Math.min(WEIGHT_MAX_KG, Math.max(WEIGHT_MIN_KG, Math.round((base + direction * 0.1) * 10) / 10));
    edit({ weight: formatNumber(next, locale, 1) });
  }

  const recent = history.slice(0, RECENT);
  const older = history.slice(RECENT);

  const formCard = (
    <Card>
      <form
        ref={formRef}
        className={styles["form"]}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !busy) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        {showRestored && (
          <p className={styles["notice"]} role="status">
            {t("checkin.draftRestored")}{" "}
            <Button
              variant="text"
              onClick={() => {
                setRestored(true);
                reset(today, rows);
              }}
            >
              {t("checkin.draftDiscard")}
            </Button>
          </p>
        )}
        <DayStrip format={dayStrip} label={t("checkin.day")} anchor={day ?? today} value={day} max={today} onChange={changeDay} />
        <Field
          label={t("checkin.weight")}
          name="weight"
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          className={styles["weight"]}
          value={form.values.weight}
          onChange={(event) => edit({ weight: event.target.value })}
          // Arrow keys step the weight like the buttons do, so the keyboard keeps its short path (weight, fat, note, save).
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            stepWeight(event.key === "ArrowUp" ? 1 : -1);
          }}
          action={
            <div className={styles["steps"]}>
              <IconButton label={t("checkin.weightLess")} variant="tonal" tabIndex={-1} onClick={() => stepWeight(-1)}>
                <Icon name="minus" />
              </IconButton>
              <IconButton label={t("checkin.weightMore")} variant="tonal" tabIndex={-1} onClick={() => stepWeight(1)}>
                <Icon name="plus" />
              </IconButton>
            </div>
          }
          {...(errors.weight !== undefined ? { error: message(errors.weight) ?? "" } : form.prefilled ? { hint: t("checkin.prefilled") } : {})}
        />
        <div className={styles["pair"]}>
          <Field
            label={t("checkin.bodyFat")}
            name="bodyFat"
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            value={form.values.bodyFat}
            onChange={(event) => edit({ bodyFat: event.target.value })}
            {...(errors.bodyFat !== undefined ? { error: message(errors.bodyFat) ?? "" } : {})}
          />
          <Field
            label={t("checkin.note")}
            name="note"
            enterKeyHint="done"
            autoComplete="off"
            value={form.values.note}
            onChange={(event) => edit({ note: event.target.value })}
            {...(errors.note !== undefined ? { error: message(errors.note) ?? "" } : {})}
          />
        </div>
        <Switch checked={form.values.outOfProtocol} onChange={(outOfProtocol) => edit({ outOfProtocol })}>
          {t("checkin.outOfProtocol")}
        </Switch>
        {form.values.outOfProtocol && <p className={styles["hint"]}>{t("checkin.outOfProtocolHint")}</p>}
        {target !== undefined && form.touched && <p className={styles["hint"]}>{t("checkin.existsHint")}</p>}
        {intervalsOnly && <p className={styles["hint"]}>{t("checkin.intervalsHint")}</p>}
        <Disclosure flush title={t("checkin.wellness")} meta={wellFilled > 0 ? String(wellFilled) : undefined} open={wellFilled > 0 || habit}>
          <div className={styles["group"]}>
            <p className={styles["hint"]}>{t("checkin.wellnessLead")}</p>
            <div className={styles["pair"]}>
              {wellnessField("sleepMinutes", "checkin.sleep")}
              {wellnessField("restingHeartRate", "checkin.restingHr")}
            </div>
            <Disclosure flush title={t("checkin.wellnessMore")} meta={moreFilled > 0 ? String(moreFilled) : undefined} open={moreFilled > 0}>
              <div className={styles["form"]}>
                {wellnessField("hrv", "checkin.hrv", t("checkin.hrvHint"))}
                {wellnessField("waterMl", "checkin.water")}
              </div>
            </Disclosure>
            {day !== null && deviceSteps !== undefined ? (
              <p className={styles["hint"]}>{fill(t("checkin.steps"), { steps: formatNumber(deviceSteps.steps, locale, 0) })}</p>
            ) : (
              <Field
                label={t("checkin.stepsField")}
                name="steps"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                value={form.values.wellness.steps}
                onChange={(event) => editWellness("steps", event.target.value)}
                {...(errors.steps !== undefined ? { error: message(errors.steps) ?? "" } : { hint: t("checkin.stepsHint") })}
              />
            )}
          </div>
        </Disclosure>
        <ActionBar
          fill
          primary={
            <Button busy={busy} onClick={() => void submit()}>
              {target === undefined ? t("checkin.save") : t("checkin.correct")}
            </Button>
          }
          {...(target === undefined
            ? {}
            : {
                destructive: (
                  <Button variant="danger" busy={busy} onClick={() => void remove(target)}>
                    {t("checkin.delete")}
                  </Button>
                ),
              })}
        />
        {day !== null && !rows.some((r) => r.weighIn.day === day) && (
          <div className={styles["skip"]}>
            {skips.has(day) ? (
              <>
                <p className={styles["notice"]} role="status">
                  {t("checkin.skipped")}
                </p>
                <Button variant="text" busy={busy} onClick={() => void setSkipped(false)}>
                  {t("checkin.unskip")}
                </Button>
              </>
            ) : (
              <>
                <QuietRow>
                  <button type="button" disabled={busy} onClick={() => void setSkipped(true)}>
                    {day === today ? t("checkin.skipToday") : t("checkin.skipDay")}
                  </button>
                </QuietRow>
                <p className={styles["hint"]}>{t("checkin.skipHint")}</p>
              </>
            )}
          </div>
        )}
      </form>
    </Card>
  );

  return (
    <>
      <Split
        asideStart
        aside={
          <>
            {formCard}
            <SupplementsRow runtime={runtime} />
            <LifestyleRow />
          </>
        }
      >
        <Section title={t("checkin.history")} meta={history.length > 0 ? String(history.length) : undefined}>
          {rejected > 0 && <p className={styles["hint"]}>{fill(t("checkin.rejected"), { count: rejected })}</p>}
          {history.length === 0 ? (
            <p className={styles["hint"]}>{t("checkin.historyEmpty")}</p>
          ) : (
            <>
              <p className={styles["legend"]}>
                <ProvenanceBadge provenance="measured" label={t("checkin.provenance.measured")} />
                <span>{t("checkin.legend")}</span>
              </p>
              <HistoryList rows={recent} replaced={replaced} locale={locale} busy={busy} onCorrect={correct} />
              {older.length > 0 && (
                <Disclosure title={fill(t("checkin.historyAll"), { count: history.length })}>
                  <HistoryList rows={older} replaced={replaced} locale={locale} busy={busy} onCorrect={correct} />
                </Disclosure>
              )}
            </>
          )}
        </Section>
      </Split>
      {notice !== null && (
        <Snackbar
          error={notice === "failed"}
          {...(notice !== "failed" && undo !== null
            ? {
                action: (
                  <Button variant="text" busy={busy} onClick={() => void undoLast(undo)}>
                    {t("checkin.undo")}
                  </Button>
                ),
              }
            : {})}
        >
          {t(`checkin.${notice}`)}
        </Snackbar>
      )}
    </>
  );
}

function HistoryList({
  rows,
  replaced,
  locale,
  busy,
  onCorrect,
}: {
  readonly rows: readonly WeighInRow[];
  readonly replaced: ReadonlySet<string>;
  readonly locale: string;
  readonly busy: boolean;
  readonly onCorrect: (row: WeighInRow) => void;
}) {
  const t = useCatalog(CHECKIN_MESSAGES);
  return (
    <List>
      {rows.map((row) => {
        const w = row.weighIn;
        const own = w.source !== "intervals";
        return (
          <ListItem
            key={w.id}
            title={
              own ? (
                <button type="button" disabled={busy} aria-label={fill(t("checkin.correctDay"), { day: formatDay(w.day, locale) })} onClick={() => onCorrect(row)}>
                  {formatDay(w.day, locale)}
                </button>
              ) : (
                formatDay(w.day, locale)
              )
            }
            description={
              <>
                <span>
                  {t(`checkin.source.${w.source}`)}
                  {w.bodyFatPercent !== undefined && ` · ${fill(t("checkin.fat"), { value: formatNumber(w.bodyFatPercent, locale, 1) })}`}
                </span>
                {replaced.has(w.id) && <span>{t("checkin.replaced")}</span>}
                {w.outOfProtocol === true && <span>{t("checkin.outOfProtocolRow")}</span>}
                {w.note !== undefined && <span>{w.note}</span>}
              </>
            }
            value={`${formatNumber(w.weightKg, locale, 2)} kg`}
          />
        );
      })}
    </List>
  );
}
