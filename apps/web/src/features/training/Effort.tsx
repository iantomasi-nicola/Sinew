import { EFFORT_MAX, EFFORT_MIN, type Activity, type WorkoutSession } from "@sinew/domain";
import { sessionLoad } from "@sinew/science";
import { Facts, ProvenanceBadge, Section } from "@sinew/ui";
import { useId, useState } from "react";
import type { AppRuntime } from "../../data/types";
import { removeFrom, saveEffort } from "./actions";
import type { TrainingFormat } from "./format";
import { activityMinutes, EFFORTS, sessionMinutes, TRAINING_LOAD_SWITCHES, useEfforts } from "./load";
import type { TrainingKey } from "./messages";
import shared from "./Training.module.css";

const LEVELS = Array.from({ length: EFFORT_MAX - EFFORT_MIN + 1 }, (_, i) => EFFORT_MIN + i);

/** The effort of a whole session on the 1..10 scale. «Not said» is the start and a real answer: it is never a zero. */
export function EffortSelect({ value, onChange, format }: { readonly value: number | null; readonly onChange: (rpe: number | null) => void; readonly format: TrainingFormat }) {
  const { t } = format;
  const hint = useId();
  return (
    <div className={shared["selectGroup"]}>
      <label className={shared["selectRow"]}>
        {t("eff.label")}
        <select className={shared["select"]} value={value === null ? "" : String(value)} aria-describedby={hint} onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}>
          <option value="">{t("eff.none")}</option>
          {LEVELS.map((level) => (
            <option key={level} value={String(level)}>
              {t(`eff.${String(level)}` as TrainingKey)}
            </option>
          ))}
        </select>
      </label>
      <p id={hint} className={shared["muted"]}>
        {t("eff.hint")}
      </p>
    </div>
  );
}

/** In the detail of something done: how hard it was, saved as soon as it is chosen, and the load that comes out of it (SCI-TR-07). */
export function EffortSection({ runtime, session, activity, format }: { readonly runtime: AppRuntime; readonly session: WorkoutSession | undefined; readonly activity: Activity | undefined; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const state = useEfforts(runtime);
  const [error, setError] = useState<string | null>(null);
  const id = session?.id ?? activity?.id;
  if (id === undefined || state.status === "loading") return null;
  if (state.status === "failed") return <p className={shared["error"]} role="alert">{tf("failed", { reason: state.message })}</p>;
  const rpe = state.efforts.find((e) => e.id === id)?.rpe ?? null;
  const minutes = session !== undefined ? sessionMinutes(session) : activity !== undefined ? activityMinutes(activity) : Number.NaN;
  const load = rpe === null ? null : sessionLoad({ rpe, minutes }, { enabled: TRAINING_LOAD_SWITCHES["SCI-TR-07"] });

  const save = async (next: number | null): Promise<void> => {
    const ctx = runtime.data.ctx;
    const written = next === null ? await removeFrom(ctx, EFFORTS, id) : await saveEffort(ctx, { id, rpe: next });
    setError(written.ok ? null : tf("failed", { reason: written.error }));
  };

  return (
    <Section title={t("eff.title")}>
      <div className={shared["form"]}>
        <EffortSelect value={rpe} onChange={(next) => void save(next)} format={format} />
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
        {load?.status === "ok" && rpe !== null && (
          <Facts
            items={[
              {
                label: t("tl.session"),
                value: <>{`${fmt.number(load.value.value, 0)} ${t("tl.unit")} `}<ProvenanceBadge provenance={load.value.provenance} label={t("p.estimated")} /></>,
                note: tf("tl.product", { rpe: String(rpe), minutes: fmt.number(minutes, 1) }),
              },
            ]}
          />
        )}
      </div>
    </Section>
  );
}
