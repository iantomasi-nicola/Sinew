import {
  BODY_COMPOSITION_REFERENCES_COLLECTION,
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  bodyCompositionReferenceToData,
  bodyCompositionSettingsFromData,
  bodyCompositionSettingsToData,
  findBodyCompositionReferences,
  findBodyCompositionSettings,
  putRecord,
  removeRecord,
  MAX_REFERENCES,
  REFERENCE_SOURCES,
  scaleMeasurementFromData,
  type BodyCompositionReference,
  type BodyCompositionSettings,
  type ReferenceSource,
} from "@sinew/data";
import type { IsoDate, ScaleMeasurement } from "@sinew/domain";
import type { Quantity } from "@sinew/science";
import { DateField, Button, buttonClassName, Disclosure, ErrorState, Field, Metric, MetricGrid, ProvenanceBadge, Section, SegmentedControl, Skeleton, Switch } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatDay, formatNumber, todayIso } from "../checkin/format";
import { PROFILE_COLLECTION, readProfile } from "../progress/profile";
import { compositionView, type CompositionView, type ReferenceStatus, type ReferenceView } from "./composition";
import { SCALE_MESSAGES, type ScaleKey } from "./messages";
import { SCALE_MEASUREMENTS_COLLECTION } from "./record";
import styles from "./Scale.module.css";

type Notice = "saved" | "removed" | "restored" | "failed" | "settingFailed";

const OFF: BodyCompositionSettings = { estimateEnabled: false, references: [] };

/** Body composition from the scale (SCI-BC-04): the switch, the range between equations, how it is computed, an external reference. */
export function CompositionSection({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SCALE_MESSAGES);
  const raw = useCollection(runtime, SCALE_MEASUREMENTS_COLLECTION);
  const stored = useCollection(runtime, BODY_COMPOSITION_SETTINGS_COLLECTION);
  const refs = useCollection(runtime, BODY_COMPOSITION_REFERENCES_COLLECTION);
  const profile = useCollection(runtime, PROFILE_COLLECTION);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The reference just deleted, kept in memory so «Undo» can put it back. */
  const [removed, setRemoved] = useState<BodyCompositionReference | null>(null);

  const ready = raw.status === "ready" && stored.status === "ready" && refs.status === "ready" && profile.status === "ready";
  const measurements = useMemo<ScaleMeasurement[]>(() => {
    if (raw.status !== "ready") return [];
    return raw.records.filter((r) => !r.deleted).flatMap((r) => {
      const read = scaleMeasurementFromData(r.data);
      return read.ok ? [read.value] : [];
    });
  }, [raw]);

  const failed = [raw, stored, refs, profile].find((s) => s.status === "failed");
  if (failed !== undefined && failed.status === "failed") return <ErrorState title={t("scale.bc.loadFailed")} />;
  if (!ready) return <Skeleton height="8rem" />;

  const lookup = findBodyCompositionSettings(stored.records);
  // Every reference the person has: their own records, plus the ones an older settings record still holds (SNW-1302).
  const references = findBodyCompositionReferences(stored.records, refs.records);
  const current: BodyCompositionSettings = { estimateEnabled: lookup.status === "ok" ? lookup.settings.estimateEnabled : OFF.estimateEnabled, references };
  const view = compositionView(measurements, lookup.status === "ok" ? { status: "ok", settings: current } : lookup, readProfile(profile.records));

  /** An older settings record (version 1 or 2) holds references in its own list: each becomes a record of its own (same id on every device) before anything else is written. */
  async function migrateOlder(): Promise<boolean> {
    if (lookup.status !== "ok" || lookup.settings.references.length === 0) return true;
    const have = new Set(refs.status === "ready" ? refs.records.map((r) => r.id) : []);
    for (const reference of lookup.settings.references) {
      if (have.has(reference.id)) continue;
      const put = await putRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_REFERENCES_COLLECTION, id: reference.id }, bodyCompositionReferenceToData(reference));
      if (!put.ok) return false;
    }
    const put = await putRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, bodyCompositionSettingsToData(lookup.settings));
    return put.ok;
  }

  async function writeSwitch(on: boolean): Promise<void> {
    const put = (await migrateOlder()) && (await putRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, bodyCompositionSettingsToData({ estimateEnabled: on }))).ok;
    setNotice(put ? null : "settingFailed");
  }

  async function addReference(reference: BodyCompositionReference, success: Notice): Promise<boolean> {
    const done = (await migrateOlder()) && (await putRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_REFERENCES_COLLECTION, id: reference.id }, bodyCompositionReferenceToData(reference))).ok;
    setNotice(done ? success : "failed");
    return done;
  }

  async function removeReference(reference: BodyCompositionReference): Promise<boolean> {
    const done = (await migrateOlder()) && (await removeRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_REFERENCES_COLLECTION, id: reference.id })).ok;
    setNotice(done ? "removed" : "failed");
    return done;
  }

  return (
    <Section title={t("scale.bc.title")}>
      <div className={styles["stack"]}>
        <Switch checked={current.estimateEnabled} onChange={(on) => void writeSwitch(on)}>
          {t("scale.bc.switch")}
        </Switch>
        <Body view={view} />
        {view.kind !== "off" && (
          <Disclosure flush title={t("scale.bc.ref.title")}>
            <ReferencePanel
              current={current}
              statuses={view.kind === "ready" ? view.references : null}
              onAdd={async (reference) => {
                setRemoved(null);
                return addReference(reference, "saved");
              }}
              onRemove={async (reference) => {
                const done = await removeReference(reference);
                setRemoved(done ? reference : null);
              }}
            />
          </Disclosure>
        )}
      </div>
      {/* Said in place, next to what changed: the weighing above may already hold the page's one snackbar. */}
      {notice !== null && (
        <div className={styles["row"]}>
          <p className={notice === "failed" || notice === "settingFailed" ? styles["problem"] : styles["note"]} role={notice === "failed" || notice === "settingFailed" ? "alert" : "status"}>
            {t(NOTICE[notice])}
          </p>
          {notice === "removed" && removed !== null && (
            <Button
              variant="text"
              onClick={() => {
                const back = removed;
                setRemoved(null);
                void addReference(back, "restored");
              }}
            >
              {t("scale.bc.ref.undo")}
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}

const NOTICE: Readonly<Record<Notice, ScaleKey>> = {
  saved: "scale.bc.ref.saved",
  removed: "scale.bc.ref.removed",
  restored: "scale.bc.ref.restored",
  failed: "scale.bc.ref.failed",
  settingFailed: "scale.bc.save.failed",
};

function Body({ view }: { readonly view: CompositionView }) {
  const t = useCatalog(SCALE_MESSAGES);
  switch (view.kind) {
    case "off":
      return <p className={styles["note"]}>{t("scale.bc.off")}</p>;
    case "needs-profile":
      return (
        <div className={styles["stack"]}>
          <p className={styles["lead"]}>{t("scale.bc.needsProfile")}</p>
          <div className={styles["row"]}>
            <Link className={buttonClassName("tonal")} to="/energy/profile">
              {t("scale.bc.openProfile")}
            </Link>
          </div>
        </div>
      );
    case "no-data":
      return <p className={styles["lead"]}>{t("scale.bc.noData")}</p>;
    case "refused":
      return <p className={styles["lead"]}>{t("scale.bc.refused")}</p>;
    case "ready":
      return <Estimate view={view} />;
  }
}

function Estimate({ view }: { readonly view: Extract<CompositionView, { kind: "ready" }> }) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const n = (value: number, digits = 1): string => formatNumber(value, locale, digits, digits);
  /** «low–high» at one decimal; when both ends read the same, one value (never «15,0–15,0»). */
  const range = (q: Quantity<string>): string => {
    if (q.uncertainty?.kind !== "range") return n(q.value);
    const low = n(q.uncertainty.low);
    const high = n(q.uncertainty.high);
    return low === high ? low : `${low}–${high}`;
  };
  const { estimate } = view;
  const day = (d: IsoDate): string => formatDay(d, locale);
  const basis = estimate.n === 1 ? fill(t("scale.bc.basisOne"), { day: day(view.to) }) : fill(t("scale.bc.basisMany"), { n: estimate.n, from: day(view.from), to: day(view.to) });
  const highest = estimate.methods.reduce((a, b) => (b.ffm.value > a.ffm.value ? b : a));
  const { calibration, items } = view.references;
  return (
    <div className={styles["stack"]}>
      <ProvenanceBadge provenance="estimated" label={t("scale.bc.provenance")} />
      <MetricGrid label={t("scale.bc.title")}>
        <Metric label={t("scale.bc.ffm")} value={range(estimate.ffm)} unit={t("scale.unit.kg")} note={fill(t("scale.bc.ffmBand"), { value: n(estimate.individualError.ffmKg) })} />
        <Metric label={t("scale.bc.fat")} value={range(estimate.bodyFat)} unit={t("scale.unit.percent")} note={fill(t("scale.bc.fatBand"), { value: n(estimate.individualError.bodyFatPoints) })} />
        {calibration !== null && (
          <Metric
            label={t(calibration.basis === "criterion" ? "scale.bc.ref.calibrated" : "scale.bc.ref.aligned")}
            value={range(calibration.calibrated)}
            unit={t("scale.unit.percent")}
            wide
            note={t(`scale.bc.ref.basis.${calibration.basis}`)}
          />
        )}
      </MetricGrid>
      {calibration !== null && <ReferenceDifference calibration={calibration} />}
      {calibration !== null && calibration.basis !== "criterion" && <p className={styles["note"]}>{t(`scale.bc.ref.caution.${calibration.basis}`)}</p>}
      <p className={styles["note"]}>{basis}</p>
      <p className={styles["note"]}>{t("scale.bc.use")}</p>
      {calibration === null && items.length > 0 && items.every((i) => i.status === "no-mornings") && <p className={styles["note"]}>{t("scale.bc.ref.noMornings")}</p>}
      <Disclosure flush title={t("scale.bc.how.title")}>
        <div className={styles["stack"]}>
          <p className={styles["note"]}>{t("scale.bc.how.mean")}</p>
          <ul className={styles["list"]}>
            <li>{t("scale.bc.how.matias")}</li>
            <li>{t("scale.bc.how.deurenberg")}</li>
          </ul>
          <p className={styles["note"]}>{fill(t("scale.bc.how.high"), { method: highest.method.id === "SCI-BC-01" ? "Matias 2021" : "Deurenberg 1991" })}</p>
          <p className={styles["note"]}>{t("scale.bc.how.band")}</p>
          <p className={styles["note"]}>{t("scale.bc.how.limits")}</p>
          <p className={styles["note"]}>{t("scale.bc.how.registry")}</p>
        </div>
      </Disclosure>
    </div>
  );
}

function ReferenceDifference({ calibration }: { readonly calibration: NonNullable<ReferenceView["calibration"]> }) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const signed = (v: number): string => `${v > 0 ? "+" : v < 0 ? "−" : ""}${formatNumber(Math.abs(v), locale, 1, 1)}`;
  const { low, high } = calibration.differencePoints;
  return <p className={styles["note"]}>{fill(t("scale.bc.ref.difference"), { low: signed(low), high: signed(high) })}</p>;
}

const STATUS_KEY: Readonly<Record<ReferenceStatus, ScaleKey>> = {
  used: "scale.bc.ref.status.used",
  outranked: "scale.bc.ref.status.outranked",
  older: "scale.bc.ref.status.older",
  "no-mornings": "scale.bc.ref.status.noMornings",
};

/** The saved references (newest first, each with what became of it) and the form to add one. */
function ReferencePanel({
  current,
  statuses,
  onAdd,
  onRemove,
}: {
  readonly current: BodyCompositionSettings;
  readonly statuses: ReferenceView | null;
  readonly onAdd: (reference: BodyCompositionReference) => Promise<boolean>;
  readonly onRemove: (reference: BodyCompositionReference) => Promise<void>;
}) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const [day, setDay] = useState<string>("");
  const [today] = useState(() => todayIso(Date.now()));
  const dateFormat = useDateFieldFormat();
  const [fat, setFat] = useState<string>("");
  const [source, setSource] = useState<ReferenceSource>("dxa");
  const [error, setError] = useState<{ readonly field: "day" | "fat"; readonly key: ScaleKey } | null>(null);
  const [busy, setBusy] = useState(false);
  const full = current.references.length >= MAX_REFERENCES;
  const rows = statuses?.items ?? current.references.slice().sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? 1 : -1)).map((reference) => ({ reference, status: null }));

  async function add(): Promise<void> {
    const value = Number(fat.trim().replace(",", "."));
    const id = crypto.randomUUID();
    const read = bodyCompositionSettingsFromData({
      version: 2,
      estimateEnabled: current.estimateEnabled,
      references: [{ id, day, bodyFatPercent: fat.trim() === "" ? Number.NaN : value, source }],
    });
    if (!read.ok) {
      setError(read.error.startsWith("references.0.day") ? { field: "day", key: "scale.bc.ref.invalidDay" } : { field: "fat", key: "scale.bc.ref.invalidFat" });
      return;
    }
    const reference = read.value.references[0];
    if (reference === undefined) return;
    setError(null);
    setBusy(true);
    if (await onAdd(reference)) {
      setDay("");
      setFat("");
    }
    setBusy(false);
  }

  return (
    <div className={styles["form"]}>
      <p className={styles["note"]}>{t("scale.bc.ref.lead")}</p>
      {rows.length > 0 && (
        <ul className={styles["refs"]} aria-label={t("scale.bc.ref.list")}>
          {rows.map(({ reference, status }) => {
            const name = t(`scale.bc.ref.src.${reference.source}`);
            const when = formatDay(reference.day, locale);
            return (
              <li key={reference.id} className={styles["ref"]}>
                <div className={styles["refText"]}>
                  <span className={styles["refMain"]}>{`${name} · ${when} · ${formatNumber(reference.bodyFatPercent, locale, 1, 1)} ${t("scale.unit.percent")}`}</span>
                  {status !== null && <span className={styles["note"]}>{t(STATUS_KEY[status])}</span>}
                </div>
                <Button variant="text" disabled={busy} aria-label={fill(t("scale.bc.ref.removeOne"), { source: name, day: when })} onClick={() => void onRemove(reference)}>
                  {t("scale.bc.ref.removeShort")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {full ? (
        <p className={styles["note"]}>{fill(t("scale.bc.ref.full"), { n: MAX_REFERENCES })}</p>
      ) : (
        <>
          <DateField label={t("scale.bc.ref.day")} format={dateFormat} today={today} max={today} value={day} onChange={setDay} {...(error?.field === "day" ? { error: t(error.key) } : {})} />
          <Field label={t("scale.bc.ref.fat")} inputMode="decimal" value={fat} onChange={(event) => setFat(event.target.value)} {...(error?.field === "fat" ? { error: t(error.key) } : {})} />
          <SegmentedControl
            label={t("scale.bc.ref.source")}
            layout="fill"
            value={source}
            options={REFERENCE_SOURCES.map((m) => ({ value: m, label: t(`scale.bc.ref.src.${m}`) }))}
            onChange={setSource}
          />
          <div className={styles["row"]}>
            <Button busy={busy} onClick={() => void add()}>
              {t("scale.bc.ref.save")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
