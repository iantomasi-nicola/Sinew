import { Disclosure, Field } from "@sinew/ui";
import { useState } from "react";
import { clock, parseClock, parseNumber, type References } from "./editor";
import type { TrainingFormat } from "./format";
import styles from "./Editor.module.css";
import shared from "./Training.module.css";

type RefKey = keyof References;

const TIMES: readonly RefKey[] = ["paceSecondsPerKm", "distancePaceSecondsPerKm", "defaultRestSeconds"];

const text = (field: RefKey, value: number | undefined): string => (value === undefined ? "" : TIMES.includes(field) ? clock(value) : String(value));

/**
 * The person's own reference values: what «100 %» means for them (pace, power, heart rate) and the time they assume for a distance, a rep and a
 * rest. They are never filled in by the app: empty means «I don't know», and then the time of that piece stays unknown. They live on this device.
 */
export function ReferencesForm({ refs, format, onChange }: { readonly refs: References; readonly format: TrainingFormat; readonly onChange: (next: References) => void }) {
  const { t } = format;
  const [drafts, setDrafts] = useState<Partial<Record<RefKey, string>>>({});
  const [bad, setBad] = useState<RefKey | null>(null);

  const commit = (field: RefKey): void => {
    const raw = drafts[field];
    if (raw === undefined) return;
    const { [field]: _removed, ...rest } = refs;
    void _removed;
    if (raw.trim() === "") {
      setBad(null);
      onChange(rest);
      return;
    }
    const value = TIMES.includes(field) ? parseClock(raw) : parseNumber(raw);
    if (value === null || value <= 0) {
      setBad(field);
      return;
    }
    setBad(null);
    onChange({ ...rest, [field]: value });
  };

  const field = (name: RefKey, label: string, hint: string): React.ReactNode => (
    <Field
      label={label}
      hint={hint}
      value={drafts[name] ?? text(name, refs[name])}
      inputMode={TIMES.includes(name) ? "text" : "decimal"}
      {...(bad === name ? { error: t("r.bad") } : {})}
      onChange={(event) => setDrafts((d) => ({ ...d, [name]: event.target.value }))}
      onBlur={() => {
        commit(name);
        setDrafts((d) => {
          const { [name]: _gone, ...rest } = d;
          void _gone;
          return rest;
        });
      }}
    />
  );

  return (
    <Disclosure title={t("r.title")}>
      <div className={styles["refs"]}>
        <p className={shared["muted"]}>{t("r.lead")}</p>
        {field("paceSecondsPerKm", t("r.pace"), t("r.paceHint"))}
        {field("ftpWatts", t("r.ftp"), t("r.ftpHint"))}
        {field("hrBpm", t("r.hr"), t("r.hrHint"))}
        {field("distancePaceSecondsPerKm", t("r.distancePace"), t("r.distancePaceHint"))}
        {field("secondsPerRep", t("r.secondsPerRep"), t("r.secondsPerRepHint"))}
        {field("defaultRestSeconds", t("r.defaultRest"), t("r.defaultRestHint"))}
      </div>
    </Disclosure>
  );
}
