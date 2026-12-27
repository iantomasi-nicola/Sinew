import { createActivity, type Activity, type IsoDate, type PlannedWorkout, type SyncedSession } from "@sinew/domain";
import { ActionBar, Button, DayStrip, Field, Select, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { saveSession } from "../icu/session-actions";
import { SESSION_MESSAGES } from "../icu/session-messages";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../pantry/format";
import { workoutSeconds } from "../today/today";
import { removeFrom, saveActivity } from "./actions";
import { parseNumber } from "./editor";
import { EffortSelect } from "./Effort";
import type { TrainingFormat } from "./format";
import { EFFORTS } from "./load";
import shared from "./Training.module.css";
import { SPORTS, type Sport } from "./training";

export interface FormProps {
  readonly runtime: AppRuntime;
  readonly today: IsoDate;
  readonly format: TrainingFormat;
  readonly onSaved: (text: string, undo: () => void) => void;
}

/** The minutes of the plan as they are typed, to correct when it went differently; empty when the plan has no honest duration. */
function plannedMinutes(from: PlannedWorkout | undefined): string {
  const seconds = from === undefined ? null : workoutSeconds(from);
  return seconds === null ? "" : String(Math.round(seconds / 60));
}

const numberText = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * A session done that no device recorded: sport, day, how long and, if wanted, how far and the average heart rate. It is saved as a manual
 * activity. With `existing` (a manual activity) the same form corrects it under the same id: what the form does not show (start minute,
 * elevation, energy) is kept, the effort is edited where it always was (the detail page), and Annulla puts the old activity back.
 * With `imported` too (a session of intervals.icu) the same fields, and the name, become the person's one by one: only what really changed
 * is kept against intervals.icu. A text left as it was gives back the exact value it came from, not the rounded one on screen.
 */
export function ActivityForm({ runtime, today, format, from, existing, imported, onSaved, backTo }: FormProps & { readonly from?: PlannedWorkout | undefined; readonly existing?: Activity; readonly imported?: SyncedSession | undefined; readonly backTo?: string }) {
  const { t } = format;
  const ts = useCatalog(SESSION_MESSAGES);
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const leave = backTo ?? "/training/log";
  const [sport, setSport] = useState<string>(existing?.sport ?? from?.sport ?? "running");
  const [day, setDay] = useState<IsoDate>(existing?.day ?? (from === undefined || from.day > today ? today : from.day));
  const was = existing === undefined ? null : { minutes: numberText(existing.durationSeconds / 60), km: existing.distanceMeters === undefined ? "" : numberText(existing.distanceMeters / 1000) };
  const [name, setName] = useState(imported?.name ?? "");
  const [minutes, setMinutes] = useState(() => was?.minutes ?? plannedMinutes(from));
  const [km, setKm] = useState(was?.km ?? "");
  const [heartRate, setHeartRate] = useState(existing?.avgHeartRate === undefined ? "" : String(existing.avgHeartRate));
  const [rpe, setRpe] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const m = parseNumber(minutes);
    if (m === null || m <= 0) return setError(t("log.badMinutes"));
    const distance = km.trim() === "" ? undefined : parseNumber(km);
    if (distance === null) return setError(t("log.badKm"));
    const bpm = heartRate.trim() === "" ? undefined : parseNumber(heartRate);
    if (bpm === null) return setError(t("log.badHeartRate"));
    const made = createActivity({
      id: existing?.id ?? ctx.newId(),
      source: existing?.source ?? "manual",
      sport,
      day,
      durationSeconds: existing !== undefined && minutes === was?.minutes ? existing.durationSeconds : Math.round(m * 60),
      ...(existing?.startMinute === undefined ? {} : { startMinute: existing.startMinute }),
      ...(existing?.elevationGainMeters === undefined ? {} : { elevationGainMeters: existing.elevationGainMeters }),
      ...(existing?.energyKcal === undefined ? {} : { energyKcal: existing.energyKcal }),
      ...(distance === undefined ? {} : { distanceMeters: existing?.distanceMeters !== undefined && km === was?.km ? existing.distanceMeters : Math.round(distance * 1000) }),
      ...(bpm === undefined ? {} : { avgHeartRate: bpm }),
    });
    if (!made.ok) return setError(made.error === "invalid-heart-rate" ? t("log.badHeartRate") : t("log.badAll"));
    const said = fill(t(existing === undefined ? "log.saved" : "log.updated"), { sport: format.sport(sport), day: format.dayLabel(day) });
    if (imported !== undefined) {
      const { durationSeconds, distanceMeters = null, avgHeartRate = null } = made.value;
      const saved = await saveSession(ctx, imported.activity.id, { name: name.trim() === "" ? null : name.trim(), sport, day, durationSeconds, distanceMeters, avgHeartRate });
      if (!saved.ok) return setError(fill(t("failed"), { reason: saved.error }));
      void navigate(leave, { replace: true });
      return onSaved(said, () => void saved.value.undo());
    }
    const written = await saveActivity(ctx, made.value, rpe);
    if (!written.ok) return setError(fill(t("failed"), { reason: written.error }));
    const activity = made.value;
    void navigate(leave, { replace: true });
    const undo =
      existing === undefined
        ? () => void Promise.all([removeFrom(ctx, "activities", activity.id), removeFrom(ctx, EFFORTS, activity.id)])
        : () => void saveActivity(ctx, existing, null);
    onSaved(said, undo);
  };

  return (
    <Sheet title={existing === undefined ? t("log.add") : t("log.edit")} closeLabel={t("close")} onClose={() => void navigate(leave)} actions={<ActionBar primary={<Button onClick={() => void save()}>{existing === undefined ? t("log.save") : t("rec.save")}</Button>} />}>
      <div className={shared["sheetForm"]}>
        {imported !== undefined && <Field label={ts("ss.field.name")} value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />}
        <label className={shared["selectRow"]}>
          {t("f.sport")}
          <Select value={sport} onChange={(event) => setSport(event.target.value)}>
            {(SPORTS.includes(sport as Sport) ? SPORTS : [sport, ...SPORTS]).map((s) => (
              <option key={s} value={s}>
                {format.sport(s)}
              </option>
            ))}
          </Select>
        </label>
        <DayStrip format={format.dayStrip} label={t("f.day")} anchor={day} value={day} onChange={setDay} max={today} />
        <Field label={t("log.minutes")} value={minutes} inputMode="decimal" {...(from === undefined || existing !== undefined || minutes === "" ? {} : { hint: t("log.fromPlan") })} onChange={(event) => setMinutes(event.target.value)} />
        <div className={shared["pair"]}>
          <Field label={t("log.km")} value={km} inputMode="decimal" hint={t("log.optional")} onChange={(event) => setKm(event.target.value)} />
          <Field label={t("log.heartRate")} value={heartRate} inputMode="numeric" hint={t("log.optional")} onChange={(event) => setHeartRate(event.target.value)} />
        </div>
        {existing === undefined && <EffortSelect value={rpe} onChange={setRpe} format={format} />}
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
