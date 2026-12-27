import type { DataContext } from "@sinew/data";
import {
  GLUCOSE_MOMENTS,
  GLUCOSE_UNITS,
  isIsoDate,
  labSeries,
  MAX_HEALTH_ATTACHMENT,
  MAX_HEALTH_NOTE,
  MAX_LAB_NAME,
  MAX_LAB_RESULTS,
  MAX_LAB_UNIT,
  type GlucoseMeasure,
  type GlucoseMoment,
  type GlucoseUnit,
  type HealthKind,
  type HealthMeasure,
  type HealthMeasureInput,
  type IsoDate,
  type LabPanel,
  type LabResult,
  type ReferenceRange,
} from "@sinew/domain";
import { DateField, ActionBar, Button, ConfirmAction, Disclosure, Field, SegmentedControl, Sheet, TimeField } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useId, useMemo, useState } from "react";
import { saveHealth } from "./data";
import { parseNumber, parseResult, useHealthFormat } from "./format";
import styles from "./Health.module.css";
import type { HealthKey } from "./messages";

interface Row {
  readonly key: number;
  readonly name: string;
  readonly result: string;
  readonly unit: string;
  readonly low: string;
  readonly high: string;
}

/** Which field each message belongs to; `form` is the line above the buttons. */
type Problems = Readonly<Record<string, string>>;

const KNOWN_ERRORS: Readonly<Record<string, { readonly field: string; readonly key: HealthKey }>> = {
  "invalid-pressure": { field: "systolic", key: "hf.error.invalid-pressure" },
  "diastolic-not-below": { field: "diastolic", key: "hf.error.diastolic-not-below" },
  "invalid-pulse": { field: "pulse", key: "hf.error.invalid-pulse" },
  "invalid-glucose": { field: "value", key: "hf.error.invalid-glucose" },
  "invalid-range": { field: "low", key: "hf.error.invalid-range" },
  "no-results": { field: "form", key: "hf.error.no-results" },
  "duplicate-result": { field: "form", key: "hf.error.duplicate-result" },
  write: { field: "form", key: "hm.writeFailed" },
};

export interface HealthSheetProps {
  readonly ctx: DataContext;
  readonly today: IsoDate;
  readonly kind: HealthKind;
  readonly editing: HealthMeasure | null;
  readonly measures: readonly HealthMeasure[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly onDelete: (measure: HealthMeasure) => void;
}

/** The form of one measure: new (`?sheet=add`) or an existing one (`?edit=<id>`). Numbers are kept in the unit they are typed in. */
export function HealthSheet({ ctx, today, kind, editing, measures, onClose, onSaved, onDelete }: HealthSheetProps) {
  const { t, tf, field: text } = useHealthFormat();
  const names = useId();
  const dateFormat = useDateFieldFormat();
  const lastGlucose = measures.find((m): m is GlucoseMeasure => m.kind === "glucose");
  const glucose = editing?.kind === "glucose" ? editing : null;
  const lastPanel = measures.find((m): m is LabPanel => m.kind === "labs");
  const known = useMemo(() => labSeries(measures.filter((m): m is LabPanel => m.kind === "labs")), [measures]);
  const rowOf = (key: number, r: Omit<LabResult, "value"> & { readonly value?: number }): Row => ({ key, name: r.name, result: r.value === undefined ? "" : `${r.bound === undefined ? "" : r.bound === "below" ? "< " : "> "}${text(r.value)}`, unit: r.unit, low: text(r.range?.low), high: text(r.range?.high) });
  const blank = (key: number): Row => ({ key, name: "", result: "", unit: "", low: "", high: "" });

  const [day, setDay] = useState<string>(editing?.day ?? today);
  const [time, setTime] = useState(editing?.time ?? "");
  const [systolic, setSystolic] = useState(editing?.kind === "pressure" ? text(editing.systolic) : "");
  const [diastolic, setDiastolic] = useState(editing?.kind === "pressure" ? text(editing.diastolic) : "");
  const [pulse, setPulse] = useState(editing?.kind === "pressure" ? text(editing.pulse) : "");
  const [value, setValue] = useState(text(glucose?.value));
  // A new glucose starts from the unit of the last one: the same meter, most of the time.
  const [unit, setUnit] = useState<GlucoseUnit>(glucose?.unit ?? lastGlucose?.unit ?? "mg/dL");
  const [moment, setMoment] = useState<GlucoseMoment>(glucose?.moment ?? "fasting");
  const [low, setLow] = useState(text(glucose?.range?.low));
  const [high, setHigh] = useState(text(glucose?.range?.high));
  const [sysLow, setSysLow] = useState(text(editing?.kind === "pressure" ? editing.systolicRange?.low : undefined));
  const [sysHigh, setSysHigh] = useState(text(editing?.kind === "pressure" ? editing.systolicRange?.high : undefined));
  const [diaLow, setDiaLow] = useState(text(editing?.kind === "pressure" ? editing.diastolicRange?.low : undefined));
  const [diaHigh, setDiaHigh] = useState(text(editing?.kind === "pressure" ? editing.diastolicRange?.high : undefined));
  const [rows, setRows] = useState<readonly Row[]>(() => (editing?.kind === "labs" ? editing.results.map((r, i) => rowOf(i, r)) : [blank(0)]));
  const [note, setNote] = useState(editing?.note ?? "");
  const [attachment, setAttachment] = useState(editing?.attachment ?? "");
  const [problems, setProblems] = useState<Problems>({});
  const [busy, setBusy] = useState(false);

  const nextKey = rows.reduce((max, r) => Math.max(max, r.key), -1) + 1;
  const change = (key: number, part: Partial<Row>): void => setRows(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  /** Choosing a name already used fills the unit and the range that are still empty: the laboratory is usually the same. */
  const rename = (row: Row, name: string): void => {
    const last = known.find((s) => s.name === name)?.points.at(-1)?.result;
    const untouched = row.unit === "" && row.low === "" && row.high === "";
    change(row.key, last !== undefined && untouched ? { name, unit: last.unit, low: text(last.range?.low), high: text(last.range?.high) } : { name });
  };

  /** What the fields say, as an input for the domain, with the fields that are not numbers marked. */
  const read = (): { readonly input: HealthMeasureInput | null; readonly problems: Problems } => {
    const found: Record<string, string> = {};
    const number = (field: string, raw: string, required: boolean): number | undefined => {
      const n = parseNumber(raw);
      if (n === null || (n === undefined && required)) found[field] = t("hf.error.number");
      return n ?? undefined;
    };
    const range = (prefix: string, from: string, to: string): { range?: ReferenceRange } => {
      const a = number(`${prefix}low`, from, false);
      const b = number(`${prefix}high`, to, false);
      if (a !== undefined && b !== undefined && a > b) found[`${prefix}low`] = t("hf.error.invalid-range");
      return a === undefined && b === undefined ? {} : { range: { ...(a === undefined ? {} : { low: a }), ...(b === undefined ? {} : { high: b }) } };
    };
    if (!isIsoDate(day) || day > today) found["day"] = t("hf.error.invalid-day");
    const common = { id: editing?.id ?? ctx.newId(), day: day as IsoDate, ...(time === "" ? {} : { time }), note, attachment };
    let input: HealthMeasureInput;
    if (kind === "pressure") {
      const p = number("pulse", pulse, false);
      const sys = range("sys-", sysLow, sysHigh).range;
      const dia = range("dia-", diaLow, diaHigh).range;
      input = {
        ...common,
        kind,
        systolic: number("systolic", systolic, true) ?? 0,
        diastolic: number("diastolic", diastolic, true) ?? 0,
        ...(p === undefined ? {} : { pulse: p }),
        ...(sys === undefined ? {} : { systolicRange: sys }),
        ...(dia === undefined ? {} : { diastolicRange: dia }),
      };
    } else if (kind === "glucose") {
      input = { ...common, kind, value: number("value", value, true) ?? 0, unit, moment, ...range("", low, high) };
    } else {
      const results = rows.flatMap((r): LabResult[] => {
        const result = parseResult(r.result);
        if (result === undefined) return [];
        if (result === null) found[`${r.key}-result`] = t("hf.error.number");
        if (r.name.trim() === "") found[`${r.key}-name`] = t("hf.error.invalid-result-name");
        const limits = range(`${r.key}-`, r.low, r.high);
        return result === null ? [] : [{ name: r.name, ...result, unit: r.unit, ...limits }];
      });
      input = { ...common, kind, results };
    }
    return { input: Object.keys(found).length === 0 ? input : null, problems: found };
  };

  const submit = async (): Promise<void> => {
    const { input, problems: found } = read();
    setProblems(found);
    if (input === null) return;
    setBusy(true);
    const saved = await saveHealth(ctx, input);
    setBusy(false);
    if (saved.ok) return onSaved();
    const e = KNOWN_ERRORS[saved.error] ?? { field: "form", key: "hf.error.other" as const };
    setProblems({ [e.field]: tf(e.key, { unit }) });
  };

  const error = (field: string): { error?: string } => (problems[field] === undefined ? {} : { error: problems[field] });
  const formId = `${names}-form`;
  const numeric = { inputMode: "decimal", autoComplete: "off" } as const;
  const reusable = editing === null && lastPanel !== undefined && rows.every((r) => r.name === "" && r.result === "");

  return (
    <Sheet
      title={t(editing === null ? `hf.new.${kind}` : `hf.edit.${kind}`)}
      closeLabel={t("hm.close")}
      onClose={onClose}
      actions={
        <>
          {problems["form"] !== undefined && (
            <p className={styles["error"]} role="alert">
              {problems["form"]}
            </p>
          )}
          <ActionBar
            primary={
              <Button type="submit" form={formId} busy={busy}>
                {t("hf.save")}
              </Button>
            }
            {...(editing === null
              ? {}
              : { destructive: <ConfirmAction label={t("hf.delete")} prompt={t("hf.deletePrompt")} confirmLabel={t("hf.delete")} cancelLabel={t("hf.cancel")} onConfirm={() => onDelete(editing)} /> })}
          />
        </>
      }
    >
      <form
        id={formId}
        className={styles["form"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {kind === "pressure" && (
          <>
            <div className={styles["pair"]}>
              <Field label={t("hf.systolic")} value={systolic} onChange={(e) => setSystolic(e.target.value)} {...numeric} {...error("systolic")} />
              <Field label={t("hf.diastolic")} value={diastolic} onChange={(e) => setDiastolic(e.target.value)} {...numeric} {...error("diastolic")} />
            </div>
            <div className={styles["pair"]}>
              <Field label={t("hf.pulse")} value={pulse} onChange={(e) => setPulse(e.target.value)} {...numeric} {...error("pulse")} />
            </div>
          </>
        )}
        {kind === "glucose" && (
          <>
            <div className={styles["pair"]}>
              <Field label={t("hf.value")} value={value} onChange={(e) => setValue(e.target.value)} {...numeric} {...error("value")} />
              <div className={styles["choice"]}>
                <span className={styles["legend"]}>{t("hf.unit")}</span>
                <SegmentedControl label={t("hf.unit")} layout="row" value={unit} options={GLUCOSE_UNITS.map((u) => ({ value: u, label: u }))} onChange={setUnit} />
              </div>
            </div>
            <SegmentedControl label={t("hf.moment")} value={moment} options={GLUCOSE_MOMENTS.map((m) => ({ value: m, label: t(`hm.moment.${m}`) }))} onChange={setMoment} />
          </>
        )}
        {kind === "labs" && (
          <>
            {reusable && (
              <div>
                <Button variant="tonal" onClick={() => setRows(lastPanel.results.map((r, i) => rowOf(i, { name: r.name, unit: r.unit, ...(r.range === undefined ? {} : { range: r.range }) })))}>
                  {t("hf.reuse")}
                </Button>
              </div>
            )}
            <datalist id={names}>
              {known.map((s) => (
                <option key={s.key} value={s.name} />
              ))}
            </datalist>
            <div className={styles["rows"]}>
              {rows.map((r, index) => (
                <div key={r.key} className={styles["test"]} role="group" aria-label={tf("hf.testN", { n: index + 1 })}>
                  <div className={styles["testHead"]}>
                    <span aria-hidden="true">{tf("hf.testN", { n: index + 1 })}</span>
                    {rows.length > 1 && (
                      <Button variant="text" aria-label={tf("hf.removeTest", { n: index + 1 })} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                        {t("hf.remove")}
                      </Button>
                    )}
                  </div>
                  <Field label={t("hf.test")} value={r.name} list={names} maxLength={MAX_LAB_NAME} autoComplete="off" onChange={(e) => rename(r, e.target.value)} {...error(`${r.key}-name`)} />
                  <div className={styles["pair"]}>
                    <Field label={t("hf.result")} value={r.result} autoComplete="off" onChange={(e) => change(r.key, { result: e.target.value })} {...error(`${r.key}-result`)} />
                    <Field label={t("hf.unit")} value={r.unit} maxLength={MAX_LAB_UNIT} autoCapitalize="none" autoComplete="off" onChange={(e) => change(r.key, { unit: e.target.value })} />
                  </div>
                  <fieldset className={styles["range"]}>
                    <legend className={styles["legend"]}>{t("hf.rangeTitle")}</legend>
                    <div className={styles["pair"]}>
                      <Field label={t("hf.low")} value={r.low} onChange={(e) => change(r.key, { low: e.target.value })} {...numeric} {...error(`${r.key}-low`)} />
                      <Field label={t("hf.high")} value={r.high} onChange={(e) => change(r.key, { high: e.target.value })} {...numeric} {...error(`${r.key}-high`)} />
                    </div>
                  </fieldset>
                </div>
              ))}
            </div>
            <p className={styles["small"]}>
              {t("hf.resultHint")} {t("hf.rangeHint")} {t("hf.reuseHint")}
            </p>
            <div>
              <Button variant="tonal" disabled={rows.length >= MAX_LAB_RESULTS} onClick={() => setRows([...rows, blank(nextKey)])}>
                {t("hf.addTest")}
              </Button>
            </div>
          </>
        )}
        <div className={styles["pair"]}>
          <DateField label={t("hf.day")} format={dateFormat} today={today} max={today} value={day} onChange={setDay} {...error("day")} />
          <TimeField label={t("hf.time")} invalid={t("hf.timeInvalid")} value={time} onChange={setTime} />
        </div>
        {kind === "pressure" && (
          <Disclosure title={t("hf.pressureRangeTitle")} open={editing?.kind === "pressure" && (editing.systolicRange !== undefined || editing.diastolicRange !== undefined)}>
            <div className={styles["group"]}>
              <div className={styles["pair"]}>
                <Field label={`${t("hf.systolic")}: ${t("hf.low")}`} value={sysLow} onChange={(e) => setSysLow(e.target.value)} {...numeric} {...error("sys-low")} />
                <Field label={`${t("hf.systolic")}: ${t("hf.high")}`} value={sysHigh} onChange={(e) => setSysHigh(e.target.value)} {...numeric} {...error("sys-high")} />
              </div>
              <div className={styles["pair"]}>
                <Field label={`${t("hf.diastolic")}: ${t("hf.low")}`} value={diaLow} onChange={(e) => setDiaLow(e.target.value)} {...numeric} {...error("dia-low")} />
                <Field label={`${t("hf.diastolic")}: ${t("hf.high")}`} value={diaHigh} onChange={(e) => setDiaHigh(e.target.value)} {...numeric} {...error("dia-high")} />
              </div>
              <p className={styles["small"]}>{t("hf.pressureRangeHint")}</p>
            </div>
          </Disclosure>
        )}
        {kind === "glucose" && (
          <Disclosure title={t("hf.rangeTitle")} open={glucose?.range !== undefined || problems["low"] !== undefined || problems["high"] !== undefined}>
            <div className={styles["group"]}>
              <div className={styles["pair"]}>
                <Field label={`${t("hf.low")} (${unit})`} value={low} onChange={(e) => setLow(e.target.value)} {...numeric} {...error("low")} />
                <Field label={`${t("hf.high")} (${unit})`} value={high} onChange={(e) => setHigh(e.target.value)} {...numeric} {...error("high")} />
              </div>
              <p className={styles["small"]}>{t("hf.rangeHint")}</p>
            </div>
          </Disclosure>
        )}
        <Disclosure title={t("hf.extra")} open={editing?.note !== undefined || editing?.attachment !== undefined}>
          <div className={styles["form"]}>
            <Field label={t("hf.note")} value={note} maxLength={MAX_HEALTH_NOTE} onChange={(e) => setNote(e.target.value)} />
            <label className={styles["label"]}>
              {t("hf.attachment")}
              <textarea className={styles["textarea"]} value={attachment} maxLength={MAX_HEALTH_ATTACHMENT} aria-describedby={`${names}-paste`} onChange={(e) => setAttachment(e.target.value)} />
            </label>
            <p id={`${names}-paste`} className={styles["small"]}>
              {t("hf.attachmentHint")}
            </p>
          </div>
        </Disclosure>
      </form>
    </Sheet>
  );
}
