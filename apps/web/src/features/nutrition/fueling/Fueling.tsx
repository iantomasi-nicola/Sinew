import { plannedWorkoutFromData } from "@sinew/data";
import type { PlannedWorkout } from "@sinew/domain";
import { fuelPlan, rehydration, type FuelPlan } from "@sinew/science";
import { Callout, Card, Chip, EmptyState, ErrorState, Facts, Field, Metric, MetricGrid, PageHeader, Section, Skeleton, Split, Switch } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { parseDecimal } from "../../checkin/format";
import { fill, useFormat } from "../../pantry/format";
import { readRows } from "../../pantry/read";
import { useToday } from "../../pantry/useKitchen";
import { rangeText } from "../intervals";
import styles from "../Nutrition.module.css";
import { Sources, type Source } from "../Sources";
import { useLastWeight, type LastWeight } from "../useWeight";
import { FUEL_MESSAGES } from "./messages";

const SOURCES: readonly Source[] = [
  { text: "Jeukendrup, Sports Medicine 2014.", doi: "10.1007/s40279-014-0148-z" },
  { text: "Kerksick et al. (ISSN), J Int Soc Sports Nutr 2017.", doi: "10.1186/s12970-017-0189-4" },
  { text: "Vitale, Getzin, Nutrients 2019.", doi: "10.3390/nu11061289" },
  { text: "Tiller et al. (ISSN), J Int Soc Sports Nutr 2019.", doi: "10.1186/s12970-019-0312-9" },
];

const PLANNED = 3;
const WORTH_FUELLING_S = 60 * 60;

/** `/meals/fueling`: what to eat and drink around one session. Nothing is saved: the session is in the address. */
export function Fueling() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(FUEL_MESSAGES);
  const last = useLastWeight(runtime);
  const planned = useCollection(runtime, "planned_workouts");
  const today = useToday(runtime);
  const next = useMemo(
    () =>
      planned.status !== "ready"
        ? []
        : readRows("planned_workouts", planned.records, plannedWorkoutFromData)
            .items.filter((w) => w.day >= today && (w.durationSeconds ?? 0) > WORTH_FUELLING_S)
            .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
            .slice(0, PLANNED),
    [planned, today],
  );
  if (last === "failed" || planned.status === "failed") return <ErrorState retry title={t("fuel.failed")}>{t("fuel.failedBody")}</ErrorState>;
  if (last === undefined || planned.status === "loading") return <Skeleton height="12rem" />;
  return <Screen last={last} planned={next} />;
}

function Screen({ last, planned }: { readonly last: LastWeight | null; readonly planned: readonly PlannedWorkout[] }) {
  const t = useCatalog(FUEL_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const typed = (value: number): string => (locale === "it" ? String(value).replace(".", ",") : String(value));
  const minutesAsked = parseDecimal(params.get("min") ?? "");
  const [hours, setHours] = useState(minutesAsked === null ? "" : String(Math.floor(minutesAsked / 60)));
  const [minutes, setMinutes] = useState(minutesAsked === null || minutesAsked % 60 === 0 ? "" : String(minutesAsked % 60));
  const [weight, setWeight] = useState(params.get("kg") ?? (last === null ? "" : typed(last.kg)));
  const [lost, setLost] = useState("");
  const again = params.get("next") === "1";

  const total = (h: string, m: string): number => (parseDecimal(h) ?? 0) * 60 + (parseDecimal(m) ?? 0);
  const put = (change: Readonly<Record<string, string | null>>): void => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const duration = total(hours, minutes);
  const kg = parseDecimal(weight);
  const plan = duration > 0 && kg !== null ? fuelPlan({ durationMin: duration, weightKg: kg, nextWithin4h: again }) : null;
  const setDuration = (h: string, m: string): void => {
    setHours(h);
    setMinutes(m);
    const sum = total(h, m);
    put({ min: sum > 0 ? String(sum) : null });
  };

  const aside = (
    <Card>
      <div className={styles["stack"]}>
        {planned.length > 0 && (
          <div className={styles["chips"]} role="group" aria-label={t("fuel.planned")}>
            {planned.map((w) => {
              const min = Math.round((w.durationSeconds ?? 0) / 60);
              return (
                <Chip key={w.id} selected={duration === min} onToggle={() => setDuration(String(Math.floor(min / 60)), min % 60 === 0 ? "" : String(min % 60))}>
                  {`${w.title} · ${format.day(w.day)}`}
                </Chip>
              );
            })}
          </div>
        )}
        <div className={styles["pair"]}>
          <Field label={t("fuel.hours")} name="hours" inputMode="numeric" autoComplete="off" value={hours} onChange={(e) => setDuration(e.target.value, minutes)} />
          <Field label={t("fuel.minutes")} name="minutes" inputMode="numeric" autoComplete="off" value={minutes} onChange={(e) => setDuration(hours, e.target.value)} />
        </div>
        <Field
          label={t("fuel.weight")}
          name="weight"
          inputMode="decimal"
          autoComplete="off"
          {...(last !== null && weight === typed(last.kg) ? { hint: fill(t("fuel.weightFrom"), { day: format.day(last.day) }) } : {})}
          value={weight}
          onChange={(e) => {
            setWeight(e.target.value);
            put({ kg: e.target.value });
          }}
        />
        <Switch checked={again} onChange={(on) => put({ next: on ? "1" : null })}>
          {t("fuel.next")}
        </Switch>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("fuel.back")}</BackLink>} title={t("fuel.title")} subtitle={t("fuel.lead")} />
      <Split asideStart aside={aside}>
        {plan === null ? (
          <EmptyState title={t("fuel.needBoth")}>{t("fuel.needBothBody")}</EmptyState>
        ) : plan.status === "invalid" ? (
          <Callout>{t("fuel.invalid")}</Callout>
        ) : (
          <Plan plan={plan.value} lost={lost} onLost={setLost} />
        )}
        <p className={styles["note"]}>{t("fuel.caveat")}</p>
        <Sources title={t("fuel.sources")} items={SOURCES} />
      </Split>
    </>
  );
}

function Plan({ plan, lost, onLost }: { readonly plan: FuelPlan; readonly lost: string; readonly onLost: (text: string) => void }) {
  const t = useCatalog(FUEL_MESSAGES);
  const format = useFormat();
  const lostKg = parseDecimal(lost);
  const drink = lostKg === null ? null : rehydration(lostKg);
  return (
    <>
      <Section title={t("fuel.during")}>
        <Card>
          {plan.carbsPerHour === null ? (
            <p>{t("fuel.noCarbs")}</p>
          ) : (
            <>
              <MetricGrid>
                <Metric label={t("fuel.carbsHour")} value={rangeText(format, plan.carbsPerHour)} {...(plan.carbsTotal === null ? {} : { note: fill(t("fuel.carbsTotal"), { total: rangeText(format, plan.carbsTotal) }) })} />
                {plan.fluidPerHour !== null && <Metric label={t("fuel.fluid")} value={rangeText(format, plan.fluidPerHour)} note={t("fuel.fluidNote")} />}
                {plan.sodiumPerHour !== null && <Metric label={t("fuel.sodium")} value={rangeText(format, plan.sodiumPerHour)} note={t("fuel.sodiumNote")} />}
              </MetricGrid>
              <p className={styles["note"]}>{plan.mixedCarbs ? `${t("fuel.mixed")} ${t("fuel.ultra")}` : t("fuel.easy")}</p>
              <p className={styles["note"]}>{t("fuel.drinkRisk")}</p>
            </>
          )}
        </Card>
      </Section>
      <Section title={t("fuel.before")}>
        <Card>{plan.carbsBefore === null ? <p>{t("fuel.noBefore")}</p> : <Facts items={[{ label: t("fuel.carbsBefore"), value: rangeText(format, plan.carbsBefore) }]} />}</Card>
      </Section>
      <Section title={t("fuel.after")}>
        <Card>
          <Facts items={[{ label: t("fuel.protein"), value: rangeText(format, plan.proteinAfter) }, ...(plan.carbsAfterPerHour === null ? [] : [{ label: t("fuel.carbsAfter"), value: rangeText(format, plan.carbsAfterPerHour) }]), ...(drink?.status === "ok" ? [{ label: t("fuel.drink"), value: `${format.number(drink.value, 0)} ml` }] : [])]} />
          {plan.carbsAfterPerHour === null && <p className={styles["note"]}>{t("fuel.noRush")}</p>}
          <Field label={t("fuel.lost")} name="lost" inputMode="decimal" autoComplete="off" hint={t("fuel.lostHint")} {...(lost.trim() !== "" && drink?.status !== "ok" ? { error: t("fuel.lostInvalid") } : {})} value={lost} onChange={(e) => onLost(e.target.value)} />
        </Card>
      </Section>
    </>
  );
}
