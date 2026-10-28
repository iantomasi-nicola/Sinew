import { putRecord, removeRecord, weighInToData } from "@sinew/data";
import { createWeighIn, isIsoDate, type IsoDate, type WeighInSource } from "@sinew/domain";
import { ActionBar, Button, Card, Disclosure, ErrorState, Field, List, ListItem, PageHeader, ProvenanceBadge, Section, Skeleton, Snackbar, Split } from "@sinew/ui";
import { useMemo, useRef, useState } from "react";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import { NOTE_MAX, valuesFor, validate, WEIGHT_MAX_KG, WEIGHT_MIN_KG, type FieldError, type FormValues } from "./form";
import { fill, formatDay, formatNumber, todayIso } from "./format";
import { CHECKIN_MESSAGES } from "./messages";
import { editableOn, readWeighIns, replacedIds, WEIGH_INS, type WeighInRow } from "./records";
import styles from "./Checkin.module.css";

/** Rows shown before the rest folds into a closed section. */
const RECENT = 7;

type Undo = { readonly kind: "remove"; readonly id: string } | { readonly kind: "restore"; readonly row: WeighInRow };
type Notice = "saved" | "corrected" | "deleted" | "undone" | "failed";
type Errors = Readonly<Partial<Record<"day" | "weight" | "bodyFat" | "note", FieldError>>>;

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
  const state = useCollection(runtime, WEIGH_INS);
  const read = useMemo(() => (state.status === "ready" ? readWeighIns(state.records) : null), [state]);
  if (state.status === "loading" || read === null) {
    if (state.status === "failed") return <ErrorState title={t("checkin.failedLoad")}>{t("checkin.failedLoadBody")}</ErrorState>;
    return <Skeleton height="12rem" />;
  }
  return <CheckinForm runtime={runtime} rows={read.rows} rejected={read.rejected} />;
}

interface FormState {
  readonly values: FormValues;
  /** The weight was filled in from the last weigh-in and not touched since. */
  readonly prefilled: boolean;
  /** The person typed in weight, fat or note: the form is a draft worth keeping. */
  readonly touched: boolean;
}

function CheckinForm({ runtime, rows, rejected }: { readonly runtime: AppRuntime; readonly rows: readonly WeighInRow[]; readonly rejected: number }) {
  const t = useCatalog(CHECKIN_MESSAGES);
  const { locale } = useLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const [today] = useState<IsoDate>(() => todayIso(runtime.data.ctx.now()));
  const [restored, setRestored] = useState(false);
  const [form, setFormState] = useState<FormState>(() => {
    const draft = loadDraft();
    if (draft !== null) return { values: draft, prefilled: false, touched: true };
    return { ...valuesFor(today, rows, locale), touched: false };
  });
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

  function reset(forDay: IsoDate, from: readonly WeighInRow[]): void {
    setForm({ ...valuesFor(forDay, from, locale), touched: false });
    setErrors({});
  }

  function edit(patch: Partial<FormValues>): void {
    setNotice(null);
    setErrors({});
    setForm({ values: { ...form.values, ...patch }, prefilled: false, touched: true });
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
    const id = target?.weighIn.id ?? runtime.data.ctx.newId();
    // A weight typed over a scale reading is a typed weight; a note added to it does not change where the number came from.
    const source: WeighInSource = target !== undefined && target.weighIn.weightKg === c.weightKg ? target.weighIn.source : "manual";
    const made = createWeighIn({
      id,
      day: c.day,
      weightKg: c.weightKg,
      source,
      ...(c.bodyFatPercent === undefined ? {} : { bodyFatPercent: c.bodyFatPercent }),
      ...(c.note === undefined ? {} : { note: c.note }),
    });
    setBusy(true);
    const written = made.ok ? await putRecord(runtime.data.ctx, { collection: WEIGH_INS, id }, weighInToData(made.value)) : null;
    setBusy(false);
    if (written === null || !written.ok) {
      setNotice("failed");
      return;
    }
    setUndo(target === undefined ? { kind: "remove", id } : { kind: "restore", row: target });
    setNotice(target === undefined ? "saved" : "corrected");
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
    setUndo({ kind: "restore", row });
    setNotice("deleted");
    if (row.weighIn.day === form.values.day) reset(row.weighIn.day, rows.filter((r) => r.weighIn.id !== row.weighIn.id));
  }

  async function undoLast(last: Undo): Promise<void> {
    setBusy(true);
    const done =
      last.kind === "remove"
        ? await removeRecord(runtime.data.ctx, { collection: WEIGH_INS, id: last.id })
        : await putRecord(runtime.data.ctx, { collection: WEIGH_INS, id: last.row.weighIn.id }, weighInToData(last.row.weighIn));
    setBusy(false);
    setUndo(null);
    if (!done.ok) {
      setNotice("failed");
      return;
    }
    setNotice("undone");
    if (day !== null) {
      const id = last.kind === "remove" ? last.id : last.row.weighIn.id;
      reset(day, last.kind === "remove" ? rows.filter((r) => r.weighIn.id !== id) : [...rows.filter((r) => r.weighIn.id !== id), last.row]);
    }
  }

  function correct(row: WeighInRow): void {
    setNotice(null);
    reset(row.weighIn.day, rows);
    queueMicrotask(() => formRef.current?.querySelector<HTMLInputElement>('input[name="weight"]')?.focus());
  }

  const message = (key: FieldError | undefined): string | undefined => {
    if (key === undefined) return undefined;
    return fill(t(`checkin.${key}`), { min: WEIGHT_MIN_KG, max: key === "errNote" ? NOTE_MAX : WEIGHT_MAX_KG });
  };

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
        <Field
          label={t("checkin.day")}
          name="day"
          type="date"
          max={today}
          value={form.values.day}
          onChange={(event) => changeDay(event.target.value)}
          {...(errors.day === undefined ? {} : { error: message(errors.day) ?? "" })}
        />
        <div className={styles["pair"]}>
          <Field
            label={t("checkin.weight")}
            name="weight"
            inputMode="decimal"
            autoComplete="off"
            value={form.values.weight}
            onChange={(event) => edit({ weight: event.target.value })}
            {...(errors.weight !== undefined ? { error: message(errors.weight) ?? "" } : form.prefilled ? { hint: t("checkin.prefilled") } : {})}
          />
          <Field
            label={t("checkin.bodyFat")}
            name="bodyFat"
            inputMode="decimal"
            autoComplete="off"
            value={form.values.bodyFat}
            onChange={(event) => edit({ bodyFat: event.target.value })}
            {...(errors.bodyFat !== undefined ? { error: message(errors.bodyFat) ?? "" } : { hint: t("checkin.bodyFatHint") })}
          />
        </div>
        {target !== undefined && form.touched && <p className={styles["hint"]}>{t("checkin.existsHint")}</p>}
        {intervalsOnly && <p className={styles["hint"]}>{t("checkin.intervalsHint")}</p>}
        <Field
          label={t("checkin.note")}
          name="note"
          autoComplete="off"
          value={form.values.note}
          onChange={(event) => edit({ note: event.target.value })}
          {...(errors.note !== undefined ? { error: message(errors.note) ?? "" } : { hint: t("checkin.noteHint") })}
        />
        <ActionBar
          sticky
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
      </form>
    </Card>
  );

  return (
    <>
      <Split asideStart aside={formCard}>
        <Section title={t("checkin.history")} meta={history.length > 0 ? String(history.length) : undefined}>
          {rejected > 0 && <p className={styles["hint"]}>{fill(t("checkin.rejected"), { count: rejected })}</p>}
          {history.length === 0 ? (
            <p className={styles["hint"]}>{t("checkin.historyEmpty")}</p>
          ) : (
            <>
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
            title={formatDay(w.day, locale)}
            description={
              <>
                <span>
                  {t(`checkin.source.${w.source}`)}
                  {w.bodyFatPercent !== undefined && ` · ${fill(t("checkin.fat"), { value: formatNumber(w.bodyFatPercent, locale, 1) })}`}
                </span>
                {replaced.has(w.id) && <span>{t("checkin.replaced")}</span>}
                {w.note !== undefined && <span>{w.note}</span>}
              </>
            }
            value={`${formatNumber(w.weightKg, locale, 2)} kg`}
            valueNote={<ProvenanceBadge provenance="measured" label={t("checkin.provenance.measured")} />}
            {...(own
              ? {
                  action: (
                    <Button variant="text" busy={busy} onClick={() => onCorrect(row)}>
                      {t("checkin.correct")}
                    </Button>
                  ),
                }
              : {})}
          />
        );
      })}
    </List>
  );
}
