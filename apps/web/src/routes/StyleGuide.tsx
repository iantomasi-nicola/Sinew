import { createConversion, createQuantity, type IsoDate, type Quantity, type Result, type Unit } from "@sinew/domain";
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ActionBar, Badge, BarChart, Button, Callout, Card, Chip, ConfirmAction, DateField, DayStrip, Disclosure, EmptyState, ErrorState, Facts, Field, IconButton, LineChart, List, ListItem, Metric, MetricGrid, PageHeader, NutriScoreBadge, ProposalReview, ProvenanceBadge,
  QuantityField, Ring, Section, SegmentedControl, Sheet, Skeleton, Sparkline, Switch, TimeField, ZoneBar,
  type Proposal, type ProposalReviewLabels, type QuantityStatus,
} from "@sinew/ui";
import { useCatalog } from "../i18n/catalog";
import { useDateFieldFormat } from "../i18n/datefield";
import { useLocale } from "../i18n/LocaleProvider";
import { useMealFormat } from "../features/mealplan/format";
import { MEALPLAN_CORE } from "../features/mealplan/messages-core";
import type { Locale } from "../i18n/messages";
import { STYLE_MESSAGES, type StyleKey } from "./style-messages";
import { Icon } from "../icons/Icon";
import styles from "./StyleGuide.module.css";
import { dateTimeFormat, numberFormat } from "../i18n/intl";

/** Colour roles shown in the guide, in the order of the tokens file. */
export const SHOWN_ROLES = [
  "primary", "on-primary", "primary-container", "on-primary-container",
  "secondary", "secondary-container", "tertiary", "error", "error-container",
  "surface", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest",
  "on-surface", "on-surface-variant", "outline", "outline-variant",
  "success", "warning", "macro-protein", "macro-carbs", "macro-fat",
] as const;

/** Synthetic samples are written by hand, so a failure here is a mistake in this file, not a runtime condition. */
function sample<T>(result: Result<T, unknown>): T {
  if (!result.ok) throw new Error("invalid style guide sample");
  return result.value;
}

/** Cooking oil: 1 ml weighs about 0.92 g. */
const OIL_DENSITY = sample(createConversion(sample(createQuantity(1, "ml")), sample(createQuantity(0.92, "g"))));

function fixedDigits(locale: Locale, digits = 0): (value: number) => string {
  const format = numberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (value) => format.format(value);
}

/** Short day and month for an ISO date, in the chosen language. */
function dateFormat(locale: Locale): (iso: string) => string {
  const format = dateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  return (iso) => format.format(new Date(`${iso}T00:00:00Z`));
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
  const t = useCatalog(STYLE_MESSAGES);
  const { locale } = useLocale();
  const [read, setRead] = useState<{ readonly value: Quantity | null; readonly status: QuantityStatus }>({ value: null, status: "empty" });
  const messages = { negative: t("style.qtyNegative"), notANumber: t("style.qtyNotNumber"), incompatible: t("style.qtyIncompatible") };
  const common = {
    label: t("style.qtyLabel"),
    unitLabel: t("style.qtyUnit"),
    unitName: (u: Unit) => u,
    messages,
    decimalSeparator: locale === "it" ? ("," as const) : ("." as const),
  };
  const readText =
    read.status === "empty" ? t("style.qtyNone") : read.status === "invalid" || read.value === null ? t("style.fieldError") : `${fixedDigits(locale, 1)(read.value.amount)} ${read.value.unit}`;

  return (
    <>
      <div className={styles["stack"]}>
        <QuantityField
          {...common}
          units={["g", "kg"]}
          hint={t("style.qtyHint")}
          alternative={{ unit: "kg", format: (c) => `≈ ${fixedDigits(locale, 3)(c.amount)} ${c.unit}` }}
          onChange={(value, status) => setRead({ value, status })}
        />
        <p className={styles["muted"]} role="status">
          {t("style.qtyRead")}: <span className={styles["mono"]}>{readText}</span>
        </p>
        <QuantityField
          {...common}
          units={["ml", "g"]}
          defaultValue={sample(createQuantity(250, "ml"))}
          alternative={{ unit: "g", conversion: OIL_DENSITY, format: (c) => `≈ ${fixedDigits(locale)(c.amount)} ${c.unit}` }}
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
  const t = useCatalog(STYLE_MESSAGES);
  const { locale } = useLocale();
  const nf = fixedDigits(locale);
  const [confirmed, setConfirmed] = useState<readonly Proposal[] | null>(null);
  const labels: ProposalReviewLabels = {
    title: t("style.prTitle"),
    current: t("style.prNow"),
    proposed: t("style.prProposed"),
    noCurrent: t("style.prNoCurrent"),
    accept: t("style.prAccept"),
    reject: t("style.prReject"),
    confirm: t("style.prConfirm"),
    cancel: t("style.btnTonal"),
    loading: t("style.loading"),
    emptyTitle: t("style.prEmptyTitle"),
    errorTitle: t("style.prErrorTitle"),
    errorBody: t("style.prErrorBody"),
    retry: t("style.errorAction"),
    summary: (accepted, total) => `${accepted} ${t("style.prOf")} ${total} ${t("style.prAccepted")}`,
    provenance: { measured: t("style.measured"), derived: t("style.derived"), estimated: t("style.estimated") },
  };
  const proposals: readonly Proposal[] = [
    { id: "protein", field: t("style.prProtein"), current: `${nf(120)} g`, proposed: `${nf(140)} g`, provenance: "estimated" },
    { id: "calories", field: t("style.prCalories"), current: null, proposed: `${nf(2600)} kcal`, provenance: "derived" },
    { id: "sleep", field: t("style.prSleep"), current: `${fixedDigits(locale, 1)(7.5)} h`, proposed: `${nf(8)} h`, provenance: "estimated" },
  ];
  const nothing = () => undefined;

  return (
    <>
      <p className={styles["muted"]}>{t("style.proposalsBody")}</p>
      <Card level="container">
        <ProposalReview proposals={proposals} labels={labels} onConfirm={setConfirmed} onCancel={nothing} />
        {confirmed !== null && (
          <p className={styles["muted"]} role="status">
            {confirmed.map((p) => p.field).join(", ")} · {t("style.prAccepted")}
          </p>
        )}
      </Card>
      <Sub title={t("style.states")}>
        <Card level="container">
          <ProposalReview proposals={[]} labels={labels} onConfirm={nothing} onCancel={nothing} />
        </Card>
        <Card level="container">
          <ProposalReview proposals={proposals} labels={labels} status="error" onConfirm={nothing} onCancel={nothing} onRetry={nothing} />
        </Card>
      </Sub>
    </>
  );
}

const SPARK_DAYS = ["2026-10-18", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27"] as const;
const SPARK_VALUES = [54, 53, 53, 52, null, 52, 51, 51, 50, 50] as const;
const LINE_DAYS = SPARK_DAYS.slice(1);
const WEIGHT = [72.4, 72.3, 72.1, null, 72.0, 71.9, 72.0, 71.8, 71.7] as const;
const TREND = [72.4, 72.3, 72.2, 72.1, 72.1, 72.0, 72.0, 71.9, 71.8] as const;
const CALORIES = [2350, 2680, null, 2900, 2500, 2750, 2100] as const;
const ZONE_MINUTES = [12, 38, 18, 9, 3] as const;

function ChartsDemo() {
  const t = useCatalog(STYLE_MESSAGES);
  const { locale } = useLocale();
  const nf0 = fixedDigits(locale);
  const nf1 = fixedDigits(locale, 1);
  const date = dateFormat(locale);
  const text = { loadingLabel: t("style.loading"), emptyLabel: t("style.chEmpty") };
  const inspectable = { ...text, tableLabel: t("style.chTable"), hintLabel: t("style.chHint") };
  const missing = t("style.chMissing");
  const percent = numberFormat(locale, { style: "percent" });
  const rings = [
    { value: 96, goal: 140, label: t("style.chRingLabel"), goalText: `${nf0(140)} g`, reachedText: `${nf0(96)} g` },
    { value: 2.6, goal: 2.4, label: t("style.chRingOver"), goalText: `${nf1(2.4)} l`, reachedText: `${nf1(2.6)} l` },
    { value: null, goal: 8, label: t("style.chRingNone"), goalText: `${nf0(8)} h`, reachedText: missing },
  ];
  const ringHeaders = { metric: t("style.chMetric"), value: t("style.chValue") };

  return (
    <>
      <Sub title={t("style.chSpark")}>
        <Card level="container">
          <Sparkline
            {...text}
            label={t("style.chSparkLabel")}
            headers={{ point: t("style.chDate"), value: "bpm" }}
            missingLabel={missing}
            formatValue={nf0}
            points={SPARK_DAYS.map((day, i) => ({ label: date(day), value: SPARK_VALUES[i] ?? null }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chLine")}>
        <Card level="container">
          <LineChart
            {...inspectable}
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
        <Card level="container">
          <BarChart
            {...inspectable}
            label={t("style.chBarLabel")}
            headers={{ category: t("style.chDate"), value: "kcal" }}
            missingLabel={missing}
            formatValue={nf0}
            bars={CALORIES.map((value, i) => ({ label: String(Number(SPARK_DAYS[i]?.slice(8))), value }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.chRing")}>
        <Card level="container">
          <div className={styles["row"]}>
            {rings.map((ring) => (
              <Ring
                key={ring.label}
                value={ring.value}
                goal={ring.goal}
                label={ring.label}
                valueText={ring.value === null ? "–" : percent.format(ring.value / ring.goal)}
                headers={ringHeaders}
                rows={[{ label: t("style.chGoal"), value: ring.goalText }, { label: t("style.chReached"), value: ring.reachedText }]}
                loadingLabel={text.loadingLabel}
                size="7rem"
              />
            ))}
          </div>
        </Card>
      </Sub>
      <Sub title={t("style.chZone")}>
        <Card level="container">
          <ZoneBar
            {...text}
            label={t("style.chZoneLabel")}
            headers={{ zone: t("style.chMetric"), value: t("style.chValue") }}
            zones={ZONE_MINUTES.map((minutes, i) => ({ id: `z${i + 1}`, label: `Z${i + 1}`, value: minutes, valueText: `${nf0(minutes)} min` }))}
          />
        </Card>
      </Sub>
      <Sub title={t("style.states")}>
        <Card level="container">
          <LineChart {...inspectable} status="loading" label={t("style.chLineLabel")} xHeader={t("style.chDate")} missingLabel={missing} series={[]} />
        </Card>
        <Card level="container">
          <BarChart {...inspectable} label={t("style.chBarLabel")} headers={{ category: t("style.chDate"), value: "kcal" }} missingLabel={missing} bars={[]} />
        </Card>
      </Sub>
    </>
  );
}

/** The page patterns put together the way a screen uses them. */
function PatternsDemo() {
  const t = useCatalog(STYLE_MESSAGES);
  const [period, setPeriod] = useState<"7" | "30">("7");
  return (
    <>
      <p className={styles["muted"]}>{t("style.patternsBody")}</p>
      <Card level="container">
        <div className={styles["demoHeader"]}>
          <p className={styles["demoTitle"]}>{t("style.ptTitle")}</p>
          <p className={styles["muted"]}>{t("style.ptSubtitle")}</p>
        </div>
        <SegmentedControl
          label={t("style.ptPeriod")}
          value={period}
          options={[
            { value: "7", label: t("style.pt7") },
            { value: "30", label: t("style.pt30") },
          ]}
          onChange={setPeriod}
        />
        <Metric size="display" label={t("style.ptTotal")} value="4,50 €" note={<ProvenanceBadge provenance="measured" label={t("style.measured")} />} />
        <MetricGrid>
          <Metric label={t("style.prProtein")} value="142" unit="g" />
          <Metric label={t("style.prCalories")} value="2480" unit="kcal" />
        </MetricGrid>
        <Section title={t("style.ptSection")} meta="1">
          <List>
            <ListItem
              title={t("style.ptRow")}
              description={t("style.ptRowDesc")}
              value="1,80 €"
              action={
                <IconButton label={t("style.icon")} variant="tonal">
                  <Icon name="check" />
                </IconButton>
              }
            />
          </List>
        </Section>
        <Facts items={[{ label: t("style.ptLast"), value: t("style.ptToday") }]} />
        <ActionBar primary={<Button>{t("style.btnFilled")}</Button>} tertiary={<Button variant="text">{t("style.btnTonal")}</Button>} />
      </Card>
    </>
  );
}

/** The pieces of a sheet (day strip, time, origin, note, two-step removal) and the sheet itself, opened by a button (here a local state: in the app a sheet is a route). */
/** A fixed week for the demo: the strip shows it as the day the item is on now. */
const DEMO_DAY = "2026-11-05" as IsoDate;

function SheetsDemo() {
  const t = useCatalog(STYLE_MESSAGES);
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [day, setDay] = useState<IsoDate | null>(null);
  const [time, setTime] = useState("");
  const [born, setBorn] = useState<string>(DEMO_DAY);
  const dateFormat = useDateFieldFormat();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Facts
        layout="grid"
        items={[
          { label: t("style.shDay"), value: t("style.shDayValue") },
          { label: t("style.shDuration"), value: "5 min" },
        ]}
      />
      <div className={styles["row"]}>
        <Badge>intervals.icu</Badge>
        <Badge tone="accent">{t("style.shChosen")}</Badge>
      </div>
      <DayStrip format={dayStrip} label={t("style.shTo")} anchor={DEMO_DAY} value={day} onChange={setDay} origin={DEMO_DAY} />
      <DateField label={t("style.shDate")} format={dateFormat} today={DEMO_DAY} max={DEMO_DAY} value={born} onChange={setBorn} />
      <TimeField label={t("style.shTime")} invalid={t("style.shTimeInvalid")} value={time} onChange={setTime} />
      <Callout>{t("style.shNote")}</Callout>
      <ConfirmAction label={t("style.btnDanger")} prompt={t("style.shAsk")} confirmLabel={t("style.btnDanger")} cancelLabel={t("style.btnTonal")} onConfirm={() => undefined} />
      <Button variant="tonal" onClick={() => setOpen(true)}>
        {t("style.shOpen")}
      </Button>
      {open && (
        <Sheet
          title={t("style.shTitle")}
          subtitle={t("style.shSubtitle")}
          meta={<Badge>intervals.icu</Badge>}
          closeLabel={t("style.shClose")}
          onClose={() => setOpen(false)}
          actions={<ActionBar secondary={<Button variant="tonal">{t("style.shSecondary")}</Button>} primary={<Button onClick={() => setOpen(false)}>{t("style.shPrimary")}</Button>} />}
        >
          <Callout>{t("style.shNote")}</Callout>
        </Sheet>
      )}
    </>
  );
}

export function StyleGuide() {
  const t = useCatalog(STYLE_MESSAGES);
  const [reminder, setReminder] = useState(true);
  const [sports, setSports] = useState<ReadonlySet<string>>(new Set(["run"]));
  const toggle = (id: string) => (on: boolean) =>
    setSports((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const sportChips: readonly (readonly [string, StyleKey])[] = [
    ["run", "style.chipRun"],
    ["cali", "style.chipCali"],
    ["bike", "style.chipBike"],
  ];

  return (
    <>
      <PageHeader title={t("style.title")} subtitle={t("style.intro")} />

      <Disclosure title={t("style.colors")}>
        <p className={styles["muted"]}>{t("style.colorsBody")}</p>
        <div className={styles["swatches"]}>
          {SHOWN_ROLES.map((role) => (
            <div key={role} className={styles["swatch"]}>
              <span className={styles["chipColor"]} style={{ "--swatch": `var(--color-${role})` } as CSSProperties} />
              {role}
            </div>
          ))}
        </div>
      </Disclosure>

      <Disclosure title={t("style.type")}>
        <p className={styles["headline"]}>{t("style.sampleHeadline")}</p>
        <p className={styles["title"]}>{t("style.sampleTitle")}</p>
        <p className={styles["text"]}>{t("style.sampleBody")}</p>
        <p className={styles["label"]}>{t("style.sampleLabel")}</p>
        <p className={styles["mono"]}>{t("style.sampleMono")}</p>
      </Disclosure>

      <Disclosure title={t("style.patterns")}>
        <PatternsDemo />
      </Disclosure>

      <Disclosure title={t("style.buttons")}>
        <ActionBar
          primary={<Button>{t("style.btnFilled")}</Button>}
          secondary={<Button variant="tonal">{t("style.btnTonal")}</Button>}
          tertiary={<Button variant="text">{t("style.btnText")}</Button>}
          destructive={<Button variant="danger">{t("style.btnDanger")}</Button>}
        />
        <div className={styles["row"]}>
          <IconButton label={t("style.icon")} variant="tonal">
            <Icon name="check" />
          </IconButton>
          <IconButton label={t("style.icon")}>
            <Icon name="check" />
          </IconButton>
        </div>
        <div className={styles["row"]}>
          <Button busy>{t("style.btnBusy")}</Button>
          <Button disabled>{t("style.btnDisabled")}</Button>
        </div>
      </Disclosure>

      <Disclosure title={t("style.sheets")}>
        <SheetsDemo />
      </Disclosure>

      <Disclosure title={t("style.fields")}>
        <Field label={t("style.fieldLabel")} hint={t("style.fieldHint")} inputMode="decimal" />
        <Field label={t("style.fieldLabel")} defaultValue="abc" error={t("style.fieldError")} />
        <Field label={t("style.fieldAction")} inputMode="numeric" hint={t("style.fieldActionHint")} action={<Button variant="tonal">{t("style.fieldActionButton")}</Button>} />
      </Disclosure>

      <Disclosure title={t("style.choices")}>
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
      </Disclosure>

      <Disclosure title={t("style.provenance")}>
        <p className={styles["muted"]}>{t("style.provenanceBody")}</p>
        <div className={styles["row"]}>
          <ProvenanceBadge provenance="measured" label={t("style.measured")} />
          <ProvenanceBadge provenance="derived" label={t("style.derived")} />
          <ProvenanceBadge provenance="estimated" label={t("style.estimated")} />
        </div>
        <div className={styles["row"]}>
          {(["a", "b", "c", "d", "e"] as const).map((grade) => (
            <NutriScoreBadge key={grade} grade={grade} label={`Nutri-Score ${grade.toUpperCase()}`} size="m" />
          ))}
          <NutriScoreBadge grade="c" label="Nutri-Score C" dated size="m" />
        </div>
      </Disclosure>

      <Disclosure title={t("style.quantity")}>
        <QuantityDemo />
      </Disclosure>

      <Disclosure title={t("style.proposals")}>
        <ProposalDemo />
      </Disclosure>

      <Disclosure title={t("style.charts")}>
        <ChartsDemo />
      </Disclosure>

      <Disclosure title={t("style.states")}>
        <Card level="container">
          <p className={styles["muted"]}>{t("style.loading")}</p>
          <Skeleton width="60%" height="1rem" />
          <Skeleton height="1rem" />
        </Card>
        <Card level="container">
          <EmptyState title={t("style.emptyTitle")} action={<Button variant="tonal">{t("style.emptyAction")}</Button>}>
            {t("style.emptyBody")}
          </EmptyState>
        </Card>
        <Card level="container">
          <ErrorState title={t("style.errorTitle")} action={<Button variant="tonal">{t("style.errorAction")}</Button>}>
            {t("style.errorBody")}
          </ErrorState>
        </Card>
      </Disclosure>

      <Disclosure title={t("style.layout")}>
        <p className={styles["muted"]}>{t("style.layoutBody")}</p>
      </Disclosure>
    </>
  );
}
