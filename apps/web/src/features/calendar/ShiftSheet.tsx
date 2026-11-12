import type { DataContext } from "@sinew/data";
import { addDays, isIsoDate, type IsoDate, type Result } from "@sinew/domain";
import { ActionBar, Button, Callout, DayStrip, Section, SegmentedControl, Sheet } from "@sinew/ui";
import { useMemo, useState } from "react";
import { mondayOf } from "../mealplan/mealplan";
import type { DayMarks } from "./calendar";
import type { CalendarFormat } from "./format";
import { CALENDAR_MESSAGES, type CalendarKey } from "./messages";
import { planShift, type Shift, type ShiftKind, type ShiftMode, type ShiftSource } from "./shift";
import styles from "./Calendar.module.css";

/** What the calendar tells the person after a shift: the sentence, and the one step that takes it back. */
export interface ShiftDone {
  readonly text: string;
  readonly undo: (ctx: DataContext) => Promise<Result<true, string>>;
}

interface Props {
  readonly day: IsoDate;
  readonly marks: DayMarks;
  readonly source: ShiftSource;
  readonly ctx: DataContext;
  readonly format: CalendarFormat;
  readonly onClose: () => void;
  readonly onDone: (done: ShiftDone) => void;
}

const errorKey = (code: string): CalendarKey | null => {
  const key = `shift.err.${code}`;
  return key in CALENDAR_MESSAGES.it ? (key as CalendarKey) : null;
};

/**
 * Move or copy the day's workouts or meals to another day, from the calendar. The choice is made with a day strip, the preview says in words
 * what will happen BEFORE the plan is touched, one tap confirms, and the calendar offers «Annulla» afterwards. The edit itself belongs to the
 * Training week and the Meal Plan (`planShift` only calls their operations).
 */
export function ShiftSheet({ day, marks, source, ctx, format, onClose, onDone }: Props) {
  const { t, tf } = format;
  const kinds: readonly ShiftKind[] = [...(marks.workouts.planned.length > 0 ? (["workouts"] as const) : []), ...(marks.meals.planned > 0 ? (["meals"] as const) : [])];
  const [kind, setKind] = useState<ShiftKind>(kinds[0] ?? "workouts");
  const [mode, setMode] = useState<ShiftMode>("move");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [monday, setMonday] = useState<IsoDate>(() => mondayOf(addDays(day, 1)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const noun = (what: ShiftKind, n: number): string => tf(`shift.noun.${what}.${n === 1 ? "one" : "other"}`, { n: String(n) });
  const failure = (code: string): string => {
    const key = errorKey(code);
    return key === null ? tf("shift.failed", { reason: code }) : t(key);
  };

  const preview = useMemo<{ readonly shift: Shift } | { readonly code: string } | null>(() => {
    if (to === null) return null;
    let n = 0;
    const planned = planShift(kind, mode, day, to, source, () => `preview-${String(n++)}`);
    return planned.ok ? { shift: planned.value } : { code: planned.error };
  }, [kind, mode, day, to, source]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => ({
    value: d,
    label: format.dayLong(d),
    weekday: format.weekdayShort(d),
    day: format.dayNumber(d),
    ...(d === day ? { disabled: true, note: t("shift.here") } : {}),
  }));

  const apply = async (): Promise<void> => {
    if (to === null) return;
    setBusy(true);
    setError(null);
    const real = planShift(kind, mode, day, to, source, () => ctx.newId());
    if (!real.ok) {
      setError(failure(real.error));
      setBusy(false);
      return;
    }
    const written = await real.value.write(ctx);
    setBusy(false);
    if (!written.ok) {
      setError(failure(written.error));
      return;
    }
    onDone({ text: tf(`shift.done.${mode}`, { what: noun(kind, real.value.preview.count), to: format.dayShort(to) }), undo: real.value.undo });
  };

  const lines: string[] = [];
  if (preview !== null && "shift" in preview && to !== null) {
    const p = preview.shift.preview;
    lines.push(tf(`shift.preview.${mode}`, { what: noun(kind, p.count), from: format.dayShort(day), to: format.dayShort(to) }));
    if (p.atTarget > 0) lines.push(tf("shift.preview.atTarget", { what: noun(kind, p.atTarget), to: format.dayShort(to) }));
    if (p.stay > 0) lines.push(tf("shift.preview.stay", { n: String(p.stay) }));
  }
  const problem = preview !== null && "code" in preview ? failure(preview.code) : null;
  const ready = preview !== null && "shift" in preview && to !== null;

  return (
    <Sheet
      title={t("shift.title")}
      subtitle={tf("shift.from", { day: format.dayLong(day) })}
      closeLabel={t("sheet.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("shift.title")}
          primary={
            <Button disabled={!ready} busy={busy} onClick={() => void apply()}>
              {to === null ? t("shift.apply.pick") : tf(`shift.apply.${mode}`, { to: format.dayShort(to) })}
            </Button>
          }
          tertiary={
            <Button variant="text" onClick={onClose}>
              {t("sheet.close")}
            </Button>
          }
        />
      }
    >
      <div className={styles["summary"]}>
        {kinds.length > 1 && (
          <SegmentedControl
            label={t("shift.what")}
            options={kinds.map((k) => ({ value: k, label: t(`shift.kind.${k}`) }))}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setError(null);
            }}
          />
        )}
        <SegmentedControl
          label={t("shift.mode")}
          options={[
            { value: "move", label: t("shift.mode.move") },
            { value: "copy", label: t("shift.mode.copy") },
          ]}
          value={mode}
          onChange={(next) => {
            setMode(next);
            setError(null);
          }}
        />
        <Section title={t("shift.to")} flush>
          <DayStrip
            label={t("shift.to")}
            days={days}
            value={to}
            onChange={(value) => {
              if (isIsoDate(value)) {
                setTo(value);
                setError(null);
              }
            }}
            range={tf("shift.range", { from: format.dayShort(monday), to: format.dayShort(addDays(monday, 6)) })}
            previousLabel={t("prev.week")}
            nextLabel={t("next.week")}
            onPage={(step) => setMonday((current) => addDays(current, step * 7))}
          />
        </Section>
        {to === null && <p className={styles["nothing"]}>{t("shift.pick")}</p>}
        {lines.length > 0 && <Callout title={t("shift.preview")}>{lines.join(" ")}</Callout>}
        {problem !== null && <Callout title={t("shift.title")}>{problem}</Callout>}
        {error !== null && (
          <div role="alert">
            <Callout title={t("shift.title")}>{error}</Callout>
          </div>
        )}
      </div>
    </Sheet>
  );
}
