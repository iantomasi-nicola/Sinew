import { createConversion, createQuantity, type Quantity, type Result, type Unit } from "@sinew/domain";
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  BarChart, Button, Card, Chip, EmptyState, ErrorState, Field, LineChart, ProposalReview, ProvenanceBadge, QuantityField, Ring, Skeleton, Sparkline, Switch, ZoneBar,
  type Proposal, type ProposalReviewLabels, type QuantityStatus,
} from "@sinew/ui";
import { useLocale, useT } from "../i18n/LocaleProvider";
import type { Locale, MessageKey } from "../i18n/messages";
import page from "./Page.module.css";
import styles from "./StyleGuide.module.css";

/** Colour roles shown in the guide, in the order of the tokens file. */
export const SHOWN_ROLES = [
  "primary", "on-primary", "primary-container", "on-primary-container",
  "secondary", "secondary-container", "tertiary", "error", "error-container",
  "surface", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest",
  "on-surface", "on-surface-variant", "outline", "outline-variant",
] as const;

/** Synthetic samples are written by hand, so a failure here is a mistake in this file, not a runtime condition. */
function sample<T>(result: Result<T, unknown>): T {
  if (!result.ok) throw new Error("invalid style guide sample");
  return result.value;
}

/** Metric symbols are the same in every language; only counted units have a word. */
function unitName(t: (key: MessageKey) => string, unit: Unit): string {
  return unit === "piece" ? t("style.unitPiece") : unit === "pack" ? t("style.unitPack") : unit;
}

/** Cooking oil: 1 ml weighs about 0.92 g. */
const OIL_DENSITY = sample(createConversion(sample(createQuantity(1, "ml")), sample(createQuantity(0.92, "g"))));

function numberFormat(locale: Locale, digits = 0): (value: number) => string {
  const format = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (value) => format.format(value);
}

/** Short day and month for an ISO date, in the chosen language. */
function dateFormat(locale: Locale): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  return (iso) => format.format(new Date(`${iso}T00:00:00Z`));
}

/** Short weekday for an ISO date, in the chosen language. */
function weekdayFormat(locale: Locale): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return (iso) => format.format(new Date(`${iso}T00:00:00Z`));
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <details className={styles["section"]}>
      <summary className={styles["summary"]}>{title}</summary>
      <div className={styles["body"]}>{children}</div>
    </details>
  );
}

function Sub({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className={styles["sub"]}>
      <h3 className={styles["subTitle"]}>{title}</h3>
      {children}
    </div>
  );
}

function QuantityDemo() {
  const t = useT();
  const { locale } = useLocale();
  const [read, setRead] = useState<{ readonly value: Quantity | null; readonly status: QuantityStatus }>({ value: null, status: "empty" });
  const messages = { negative: t("style.qtyNegative"), notANumber: t("style.qtyNotNumber"), incompatible: t("style.qtyIncompatible") };
  const common = {
    label: t("style.qtyLabel"),
    unitLabel: t("style.qtyUnit"),
    unitName: (u: Unit) => unitName(t, u),
    messages,
    decimalSeparator: locale === "it" ? ("," as const) : ("." as const),
  };
  const readText =
    read.status === "empty" ? t("style.qtyNone") : read.status === "invalid" || read.value === null ? t("style.qtyInvalid") : `${numberFormat(locale, 1)(read.value.amount)} ${unitName(t, read.value.unit)}`;

  return (
    <>
      <p className={styles["muted"]}>{t("style.quantityBody")}</p>
      <div className={styles["stack"]}>
        <QuantityField
          {...common}
          units={["g", "kg"]}
          hint={t("style.qtyHint")}
          alternative={{ unit: "kg", format: (c) => `≈ ${numberFormat(locale, 3)(c.amount)} ${unitName(t, c.unit)}` }}
          onChange={(value, status) => setRead({ value, status })}
        />
        <p className={styles["muted"]} role="status">
          {t("style.qtyRead")}: <span className={styles["mono"]}>{readText}</span>
        </p>
        <QuantityField
          {...common}
          label={t("style.qtyDensity")}
          units={["ml", "g"]}
          defaultValue={sample(createQuantity(250, "ml"))}
          alternative={{ unit: "g", conversion: OIL_DENSITY, format: (c) => `≈ ${numberFormat(locale)(c.amount)} ${unitName(t, c.unit)}` }}
          onChange={() => undefined}
        />
        <QuantityField
          {...common}
          units={["ml", "g"]}
          defaultValue={sample(createQuantity(100, "ml"))}
          alternative={{ unit: "g", format: (c) => String(c.amount) }}
          onChange={() => undefined}
        />
      </div>
    </>
  );
}

function ProposalDemo() {
  const t = useT();
  const { locale } = useLocale();
  const nf = numberFormat(locale);
  const [confirmed, setConfirmed] = useState<readonly Proposal[] | null>(null);
  const labels: ProposalReviewLabels = {
    title: t("style.prTitle"),
    current: t("style.prNow"),
    proposed: t("style.prProposed"),
    noCurrent: t("style.prNoCurrent"),
    accept: t("style.prAccept"),
    reject: t("style.prReject"),
    confirm: t("style.prConfirm"),
    cancel: t("style.prCancel"),
    loading: t("style.loading"),
    emptyTitle: t("style.prEmptyTitle"),
    emptyBody: t("style.prEmptyBody"),
    errorTitle: t("style.prErrorTitle"),
    errorBody: t("style.prErrorBody"),
    retry: t("style.errorAction"),
    summary: (accepted, total) => `${accepted} ${t("style.prOf")} ${total} ${t("style.prAccepted")}`,
    provenance: { measured: t("style.measured"), derived: t("style.derived"), estimated: t("style.estimated") },
  };
  const proposals: readonly Proposal[] = [
    { id: "protein", field: t("style.prProtein"), current: `${nf(120)} g`, proposed: `${nf(140)} g`, provenance: "estimated" },
    { id: "calories", field: t("style.prCalories"), current: null, proposed: `${nf(2600)} kcal`, provenance: "derived" },
    { id: "sleep", field: t("style.prSleep"), current: `${numberFormat(locale, 1)(7.5)} h`, proposed: `${nf(8)} h`, provenance: "estimated" },
  ];
  const nothing = () => undefined;

  return (
    <>
      <p className={styles["muted"]}>{t("style.proposalsBody")}</p>
      <Card level="raised">
        <ProposalReview proposals={proposals} labels={labels} onConfirm={setConfirmed} onCancel={nothing} />
        {confirmed !== null && (
          <p className={styles["muted"]} role="status">
            {confirmed.map((p) => p.field).join(", ")} · {t("style.prAccepted")}
          </p>
        )}
      </Card>
      <Sub title={t("style.prStates")}>
        <Card level="raised">
          <ProposalReview proposals={[]} labels={labels} onConfirm={nothing} onCancel={nothing} />
        </Card>
        <Card level="raised">
          <ProposalReview proposals={proposals} labels={labels} status="error" onConfirm={nothing} onCancel={nothing} onRetry={nothing} />
        </Card>
        <Card level="raised">
          <ProposalReview proposals={proposals} labels={labels} status="loading" onConfirm={nothing} onCancel={nothing} />
        </Card>
      </Sub>
    </>
  );
}

const SPARK_DAYS = ["2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27"] as const;
const SPARK_VALUES = [52, 53, 52, 51, null, 52, 53, 52, 51, 52] as const;
const LINE_DAYS = SPARK_DAYS.slice(1);
const WEIGHT = [72.4, 72.3, 72.1, null, 72.0, 71.9, 72.0, 71.8, 71.7] as const;
const TREND = [72.4, 72.3, 72.2, 72.1, 72.1, 72.0, 72.0, 71.9, 71.8] as const;
const CALORIES = [2350, 2680, null, 2900, 2500, 2750, 2100] as const;
const ZONE_MINUTES = [12, 38, 18, 9, 3] as const;
const WEEK = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"] as const;

function ChartsDemo() {
  const t = useT();
  const { locale } = useLocale();
  const nf0 = numberFormat(locale);
  const nf1 = numberFormat(locale, 1);
  const date = dateFormat(locale);
  const weekday = weekdayFormat(locale);
  const text = { loadingLabel: t("style.loading"), emptyLabel: t("style.chEmpty") };
  const missing = t("style.chMissing");
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const goalRows = (goal: string, reached: string) => [{ label: t("style.chGoal"), value: goal }, { label: t("style.chReached"), value: reached }];
  const ringHeaders = { metric: t("style.chMetric"), value: t("style.chValue") };

  return (
    <>
      <p className={styles["muted"]}>{t("style.chartsBody")}</p>
      <Sub title={t("style.chSpark")}>
        <Card>
          <Sparkline
            {...text}
            label={t("style.chSparkLabel")}
            headers={{ point: t("style.chDate"), value: t("style.chBpm") }}
            missingLabel={missing}
            formatValue={nf0}
            points={SPARK_DAYS.map((day, i) => ({ label: date(day), value: SPARK_VALUES[i] ?? null }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chLine")}>
        <Card>
          <LineChart
            {...text}
            label={t("style.chLineLabel")}
            xHeader={t("style.chDate")}
            missingLabel={missing}
            formatX={date}
            formatY={nf1}
            series={[
              { id: "weight", label: t("style.chWeight"), points: LINE_DAYS.map((x, i) => ({ x, y: WEIGHT[i] ?? null })) },
              { id: "trend", label: t("style.chTrend"), points: LINE_DAYS.map((x, i) => ({ x, y: TREND[i] ?? null })) },
            ]}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chBar")}>
        <Card>
          <BarChart
            {...text}
            label={t("style.chBarLabel")}
            headers={{ category: t("style.chDay"), value: "kcal" }}
            missingLabel={missing}
            formatValue={nf0}
            reference={{ value: 2600, label: t("style.chTarget") }}
            bars={CALORIES.map((value, i) => ({ label: weekday(WEEK[i] ?? WEEK[0]), value }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chRing")}>
        <Card>
          <div className={styles["row"]}>
            <Ring
              value={96}
              goal={140}
              label={t("style.chRingLabel")}
              valueText={percent.format(96 / 140)}
              caption={t("style.chProteinCaption")}
              headers={ringHeaders}
              rows={goalRows(`${nf0(140)} g`, `${nf0(96)} g`)}
              loadingLabel={text.loadingLabel}
            />
            <Ring
              value={2.6}
              goal={2.4}
              label={t("style.chRingOver")}
              valueText={percent.format(2.6 / 2.4)}
              headers={ringHeaders}
              rows={goalRows(`${nf1(2.4)} l`, `${nf1(2.6)} l`)}
              loadingLabel={text.loadingLabel}
            />
            <Ring
              value={null}
              goal={8}
              label={t("style.chRingNone")}
              valueText="–"
              headers={ringHeaders}
              rows={goalRows(`${nf0(8)} h`, missing)}
              loadingLabel={text.loadingLabel}
            />
          </div>
        </Card>
      </Sub>
      <Sub title={t("style.chZone")}>
        <Card>
          <ZoneBar
            {...text}
            label={t("style.chZoneLabel")}
            headers={{ zone: t("style.chZoneHeader"), value: t("style.chValue") }}
            zones={ZONE_MINUTES.map((minutes, i) => ({ id: `z${i + 1}`, label: `Z${i + 1}`, value: minutes, valueText: `${nf0(minutes)} min` }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chStates")}>
        <Card>
          <LineChart {...text} status="loading" label={t("style.chLineLabel")} xHeader={t("style.chDate")} missingLabel={missing} series={[]} />
        </Card>
        <Card>
          <BarChart {...text} label={t("style.chBarLabel")} headers={{ category: t("style.chDay"), value: "kcal" }} missingLabel={missing} bars={[]} />
        </Card>
        <Card>
          <Ring value={null} goal={1} status="loading" label={t("style.chRingNone")} valueText="–" headers={ringHeaders} rows={[]} loadingLabel={text.loadingLabel} />
        </Card>
      </Sub>
    </>
  );
}

export function StyleGuide() {
  const t = useT();
  const [reminder, setReminder] = useState(true);
  const [sports, setSports] = useState<ReadonlySet<string>>(new Set(["run"]));
  const toggle = (id: string) => (on: boolean) =>
    setSports((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const sportChips: readonly (readonly [string, MessageKey])[] = [
    ["run", "style.chipRun"],
    ["cali", "style.chipCali"],
    ["bike", "style.chipBike"],
  ];

  return (
    <>
      <h1 className={page["title"]}>{t("style.title")}</h1>
      <p className={page["lead"]}>{t("style.intro")}</p>

      <Section title={t("style.colors")}>
        <p className={styles["muted"]}>{t("style.colorsBody")}</p>
        <div className={styles["swatches"]}>
          {SHOWN_ROLES.map((role) => (
            <div key={role} className={styles["swatch"]}>
              <span className={styles["chipColor"]} style={{ "--swatch": `var(--color-${role})` } as CSSProperties} />
              {role}
            </div>
          ))}
        </div>
      </Section>

      <Section title={t("style.type")}>
        <p className={styles["headline"]}>{t("style.sampleHeadline")}</p>
        <p className={styles["title"]}>{t("style.sampleTitle")}</p>
        <p className={styles["text"]}>{t("style.sampleBody")}</p>
        <p className={styles["label"]}>{t("style.sampleLabel")}</p>
        <p className={styles["mono"]}>{t("style.sampleMono")}</p>
      </Section>

      <Section title={t("style.buttons")}>
        <div className={styles["row"]}>
          <Button>{t("style.btnFilled")}</Button>
          <Button variant="tonal">{t("style.btnTonal")}</Button>
          <Button variant="text">{t("style.btnText")}</Button>
        </div>
        <div className={styles["row"]}>
          <Button busy>{t("style.btnBusy")}</Button>
          <Button disabled>{t("style.btnDisabled")}</Button>
        </div>
      </Section>

      <Section title={t("style.fields")}>
        <Field label={t("style.fieldLabel")} hint={t("style.fieldHint")} inputMode="decimal" />
        <Field label={t("style.fieldLabel")} defaultValue="abc" error={t("style.fieldError")} />
      </Section>

      <Section title={t("style.choices")}>
        <Switch checked={reminder} onChange={setReminder}>
          {t("style.switch")}
        </Switch>
        <div className={styles["row"]}>
          {sportChips.map(([id, label]) => (
            <Chip key={id} selected={sports.has(id)} onToggle={toggle(id)}>
              {t(label)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title={t("style.provenance")}>
        <p className={styles["muted"]}>{t("style.provenanceBody")}</p>
        <div className={styles["row"]}>
          <ProvenanceBadge provenance="measured" label={t("style.measured")} />
          <ProvenanceBadge provenance="derived" label={t("style.derived")} />
          <ProvenanceBadge provenance="estimated" label={t("style.estimated")} />
        </div>
      </Section>

      <Section title={t("style.quantity")}>
        <QuantityDemo />
      </Section>

      <Section title={t("style.proposals")}>
        <ProposalDemo />
      </Section>

      <Section title={t("style.charts")}>
        <ChartsDemo />
      </Section>

      <Section title={t("style.states")}>
        <Card>
          <p className={styles["muted"]}>{t("style.loading")}</p>
          <Skeleton width="60%" />
          <Skeleton />
        </Card>
        <Card level="raised">
          <EmptyState title={t("style.emptyTitle")} action={<Button variant="tonal">{t("style.emptyAction")}</Button>}>
            {t("style.emptyBody")}
          </EmptyState>
        </Card>
        <Card>
          <ErrorState title={t("style.errorTitle")} action={<Button variant="tonal">{t("style.errorAction")}</Button>}>
            {t("style.errorBody")}
          </ErrorState>
        </Card>
      </Section>

      <Section title={t("style.layout")}>
        <p className={styles["muted"]}>{t("style.layoutBody")}</p>
      </Section>
    </>
  );
}
