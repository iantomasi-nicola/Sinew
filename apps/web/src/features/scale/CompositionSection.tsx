import {
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  bodyCompositionSettingsFromData,
  bodyCompositionSettingsToData,
  findBodyCompositionSettings,
  putRecord,
  REFERENCE_METHODS,
  scaleMeasurementFromData,
  type BodyCompositionSettings,
  type ReferenceMethod,
} from "@sinew/data";
import type { IsoDate, ScaleMeasurement } from "@sinew/domain";
import type { Quantity } from "@sinew/science";
import { Button, buttonClassName, Disclosure, ErrorState, Field, Metric, MetricGrid, ProvenanceBadge, Section, SegmentedControl, Skeleton, Switch } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatDay, formatNumber } from "../checkin/format";
import { PROFILE_COLLECTION, readProfile } from "../progress/profile";
import { compositionView, type CompositionView, type ReferenceView } from "./composition";
import { SCALE_MESSAGES, type ScaleKey } from "./messages";
import { SCALE_MEASUREMENTS_COLLECTION } from "./record";
import styles from "./Scale.module.css";

type Notice = "saved" | "removed" | "failed" | "settingFailed";

const OFF: BodyCompositionSettings = { estimateEnabled: false };

/** Body composition from the scale (SCI-BC-04): the switch, the range between equations, how it is computed, an external reference. */
export function CompositionSection({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SCALE_MESSAGES);
  const raw = useCollection(runtime, SCALE_MEASUREMENTS_COLLECTION);
  const stored = useCollection(runtime, BODY_COMPOSITION_SETTINGS_COLLECTION);
  const profile = useCollection(runtime, PROFILE_COLLECTION);
  const [notice, setNotice] = useState<Notice | null>(null);

  const ready = raw.status === "ready" && stored.status === "ready" && profile.status === "ready";
  const measurements = useMemo<ScaleMeasurement[]>(() => {
    if (raw.status !== "ready") return [];
    return raw.records.filter((r) => !r.deleted).flatMap((r) => {
      const read = scaleMeasurementFromData(r.data);
      return read.ok ? [read.value] : [];
    });
  }, [raw]);

  const failed = [raw, stored, profile].find((s) => s.status === "failed");
  if (failed !== undefined && failed.status === "failed") return <ErrorState title={failed.message} />;
  if (!ready) return <Skeleton height="8rem" />;

  const lookup = findBodyCompositionSettings(stored.records);
  const current = lookup.status === "ok" ? lookup.settings : OFF;
  const view = compositionView(measurements, lookup, readProfile(profile.records));

  async function write(next: BodyCompositionSettings, success: Notice | null, failure: Notice): Promise<boolean> {
    const put = await putRecord(runtime.data.ctx, { collection: BODY_COMPOSITION_SETTINGS_COLLECTION, id: BODY_COMPOSITION_SETTINGS_ID }, bodyCompositionSettingsToData(next));
    setNotice(put.ok ? success : failure);
    return put.ok;
  }

  return (
    <Section title={t("scale.bc.title")}>
      <div className={styles["stack"]}>
        <Switch checked={current.estimateEnabled} onChange={(on) => void write({ ...current, estimateEnabled: on }, null, "settingFailed")}>
          {t("scale.bc.switch")}
        </Switch>
        <Body view={view} />
        {view.kind !== "off" && (
          <Disclosure flush title={t("scale.bc.ref.title")}>
            <ReferenceForm
              current={current}
              onSave={(next, success) => write(next, success, "failed")}
            />
          </Disclosure>
        )}
      </div>
      {/* Said in place, next to what changed: the weighing above may already hold the page's one snackbar. */}
      {notice !== null && (
        <p className={notice === "failed" || notice === "settingFailed" ? styles["problem"] : styles["note"]} role={notice === "failed" || notice === "settingFailed" ? "alert" : "status"}>
          {t(NOTICE[notice])}
        </p>
      )}
    </Section>
  );
}

const NOTICE: Readonly<Record<Notice, ScaleKey>> = {
  saved: "scale.bc.ref.saved",
  removed: "scale.bc.ref.removed",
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
  const reference = view.reference;
  return (
    <div className={styles["stack"]}>
      <ProvenanceBadge provenance="estimated" label={t("scale.bc.provenance")} />
      <MetricGrid label={t("scale.bc.title")}>
        <Metric label={t("scale.bc.ffm")} value={range(estimate.ffm)} unit={t("scale.unit.kg")} note={fill(t("scale.bc.ffmBand"), { value: n(estimate.individualError.ffmKg) })} />
        <Metric label={t("scale.bc.fat")} value={range(estimate.bodyFat)} unit={t("scale.unit.percent")} note={fill(t("scale.bc.fatBand"), { value: n(estimate.individualError.bodyFatPoints) })} />
        {reference?.kind === "compared" && (
          <Metric label={t("scale.bc.ref.calibrated")} value={range(reference.comparison.calibrated)} unit={t("scale.unit.percent")} note={<ReferenceSource reference={reference} />} />
        )}
      </MetricGrid>
      {reference?.kind === "compared" && <ReferenceDifference reference={reference} />}
      <p className={styles["note"]}>{basis}</p>
      <p className={styles["note"]}>{t("scale.bc.use")}</p>
      {reference?.kind === "no-mornings" && <p className={styles["note"]}>{fill(t("scale.bc.ref.noMornings"), { day: day(reference.reference.day) })}</p>}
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

type Compared = Extract<ReferenceView, { kind: "compared" }>;

function ReferenceSource({ reference }: { readonly reference: Compared }) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  return <>{fill(t("scale.bc.ref.measured"), { method: t(`scale.bc.ref.${reference.reference.method}`), day: formatDay(reference.reference.day, locale) })}</>;
}

function ReferenceDifference({ reference }: { readonly reference: Compared }) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const signed = (v: number): string => `${v > 0 ? "+" : v < 0 ? "−" : ""}${formatNumber(Math.abs(v), locale, 1, 1)}`;
  const { low, high } = reference.comparison.differencePoints;
  return <p className={styles["note"]}>{fill(t("scale.bc.ref.difference"), { low: signed(low), high: signed(high) })}</p>;
}

function ReferenceForm({
  current,
  onSave,
}: {
  readonly current: BodyCompositionSettings;
  readonly onSave: (next: BodyCompositionSettings, success: Notice) => Promise<boolean>;
}) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const existing = current.reference;
  const [day, setDay] = useState<string>(existing?.day ?? "");
  const [fat, setFat] = useState<string>(existing === undefined ? "" : formatNumber(existing.bodyFatPercent, locale, 1));
  const [method, setMethod] = useState<ReferenceMethod>(existing?.method ?? "dxa");
  const [error, setError] = useState<{ readonly field: "day" | "fat"; readonly key: ScaleKey } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(): Promise<void> {
    const value = Number(fat.trim().replace(",", "."));
    const read = bodyCompositionSettingsFromData({ estimateEnabled: current.estimateEnabled, reference: { day, bodyFatPercent: fat.trim() === "" ? Number.NaN : value, method } });
    if (!read.ok) {
      setError(read.error.startsWith("reference.day") ? { field: "day", key: "scale.bc.ref.invalidDay" } : { field: "fat", key: "scale.bc.ref.invalidFat" });
      return;
    }
    setError(null);
    setBusy(true);
    await onSave(read.value, "saved");
    setBusy(false);
  }

  async function remove(): Promise<void> {
    setBusy(true);
    if (await onSave({ estimateEnabled: current.estimateEnabled }, "removed")) {
      setDay("");
      setFat("");
    }
    setBusy(false);
  }

  return (
    <div className={styles["form"]}>
      <p className={styles["note"]}>{t("scale.bc.ref.lead")}</p>
      <Field
        label={t("scale.bc.ref.day")}
        type="date"
        value={day}
        onChange={(event) => setDay(event.target.value)}
        {...(error?.field === "day" ? { error: t(error.key) } : {})}
      />
      <Field
        label={t("scale.bc.ref.fat")}
        inputMode="decimal"
        value={fat}
        onChange={(event) => setFat(event.target.value)}
        {...(error?.field === "fat" ? { error: t(error.key) } : {})}
      />
      <SegmentedControl
        label={t("scale.bc.ref.method")}
        layout="fill"
        value={method}
        options={REFERENCE_METHODS.map((m) => ({ value: m, label: t(`scale.bc.ref.${m}`) }))}
        onChange={setMethod}
      />
      <div className={styles["row"]}>
        <Button busy={busy} onClick={() => void save()}>
          {t("scale.bc.ref.save")}
        </Button>
        {existing !== undefined && (
          <Button variant="text" disabled={busy} onClick={() => void remove()}>
            {t("scale.bc.ref.remove")}
          </Button>
        )}
      </div>
    </div>
  );
}
