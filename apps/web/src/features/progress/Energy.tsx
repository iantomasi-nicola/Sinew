import { kcalReference, type NutritionTargetsLookup } from "@sinew/data";
import type { IsoDate, Provenance } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, Card, Disclosure, ErrorState, Facts, GapList, Metric, PageHeader, ProvenanceBadge, Skeleton } from "@sinew/ui";
import { useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatSigned, todayIso } from "../checkin/format";
import { adoptKcalSuggestion } from "../mealplan/actions";
import { useBodyData, type BodyData } from "./data";
import { energyTarget, observedEnergy, restingEnergy, type Observed, type Rmr, type Target } from "./energy";
import { factorialEnergy, type Factorial } from "./factorial";
import { FACTORIAL_SWITCHES, METHODS, type MethodId } from "./methods";
import { PROGRESS_MESSAGES } from "./messages";
import styles from "./Progress.module.css";

/** Energy: the resting need, the need observed from weight and intake, and the goal built on it. Only what the registry defines. */
export function Energy() {
  const t = useCatalog(PROGRESS_MESSAGES);
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title={t("energy.title")}
        subtitle={t("energy.lead")}
        action={
          <Button variant="tonal" onClick={() => void navigate("/energy/profile")}>
            {t("energy.editProfile")}
          </Button>
        }
      />
      <WithRuntime>{(runtime) => <EnergyData runtime={runtime} />}</WithRuntime>
    </>
  );
}

function EnergyData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const state = useBodyData(runtime);
  if (state.status === "failed") return <ErrorState retry title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <EnergyView runtime={runtime} today={todayIso(runtime.data.ctx.now())} data={state.data} />;
}

function EnergyView({ runtime, today, data }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly data: BodyData }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const { locale } = useLocale();
  const profile = data.profile.status === "ok" ? data.profile.profile : null;
  const weighIns = useMemo(() => data.weighIns.map((r) => r.weighIn), [data.weighIns]);
  const rmr = useMemo(() => restingEnergy(profile, weighIns, today), [profile, weighIns, today]);
  const observed = useMemo(() => observedEnergy(weighIns, data.meals, data.foods, data.recipes, today), [weighIns, data, today]);
  const target = useMemo(() => energyTarget(observed, profile), [observed, profile]);
  const factorial = useMemo(
    () =>
      factorialEnergy({
        switches: FACTORIAL_SWITCHES,
        rmrKcalPerDay: rmr.status === "ok" ? rmr.rmr.value : null,
        weightKg: rmr.status === "ok" ? rmr.weightKg : null,
        activities: data.activities,
        sessions: data.sessions,
        steps: data.steps,
        meals: data.meals,
        foods: data.foods,
        recipes: data.recipes,
        today,
      }),
    [rmr, data, today],
  );

  // What cannot be calculated yet is one quiet list at the end (as in Progress), not a card of its own per missing part.
  const profileInvalid = data.profile.status === "invalid";
  const waiting: GapRow[] = [];
  if (rmr.status === "no-profile") waiting.push({ to: "/energy/profile", title: t("energy.resting"), lines: profileInvalid ? [t("energy.profileInvalid"), t("energy.profileInvalidBody")] : [t("energy.needProfile"), t("energy.needProfileBody")] });
  if (rmr.status === "no-weight") waiting.push({ to: "/checkin", title: t("energy.resting"), lines: [t("energy.needWeight"), t("energy.needWeightBody")] });
  if (rmr.status === "no-age") waiting.push({ to: "/energy/profile", title: t("energy.resting"), lines: [t("energy.needAge"), t("energy.needAgeBody")] });
  if (observed.status === "insufficient") {
    waiting.push({
      to: "/checkin",
      title: t("energy.observed"),
      lines: [
        t("energy.observedWait"),
        t("energy.observedWaitBody"),
      ],
    });
  }
  if (factorial.status === "no-steps") waiting.push({ to: "/intervals", title: t("energy.factorial"), lines: [t("energy.factorialNoSteps"), t("energy.factorialNoStepsBody")] });

  return (
    <>
      {data.rejected > 0 && <p className={styles["small"]}>{fill(t("energy.rejected"), { count: data.rejected })}</p>}
      <div className={styles["metrics"]}>
        <div className={styles["column"]}>
          <TargetCard runtime={runtime} target={target} saved={data.targets} observed={observed} locale={locale} />
          {(rmr.status === "ok" || rmr.status === "invalid") && <RestingCard rmr={rmr} locale={locale} />}
        </div>
        <div className={styles["column"]}>
          {observed.status !== "insufficient" && <ObservedCard observed={observed} locale={locale} />}
          {factorial.status !== "no-steps" && factorial.status !== "no-rmr" && <FactorialCard factorial={factorial} restShown={rmr.status === "ok"} locale={locale} />}
        </div>
      </div>
      <GapList
        title={t("progress.waiting")}
        items={waiting.map((row) => ({ id: row.to + row.title, title: <Link to={row.to}>{row.title}</Link>, lines: row.lines }))}
      />
      <Disclosure title={t("energy.how")}>
        <p className={styles["small"]}>{t("energy.howLead")}</p>
        {(Object.keys(METHODS) as MethodId[]).map((id) => (
          <Method key={id} id={id} />
        ))}
        <p className={styles["small"]}>{t("energy.howNotActive")}</p>
      </Disclosure>
    </>
  );
}

interface GapRow {
  readonly to: string;
  readonly title: string;
  readonly lines: readonly string[];
}

function Badge({ provenance }: { readonly provenance: Provenance }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return <ProvenanceBadge provenance={provenance} label={t(`energy.provenance.${provenance}`)} />;
}

function RestingCard({ rmr, locale }: { readonly rmr: Rmr; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
        <h2 className={styles["heading"]}>{t("energy.resting")}</h2>
        {rmr.status === "ok" && (
          <>
            <Metric size="display" value={formatNumber(rmr.rmr.value, locale, 0)} unit={t("energy.kcalDayUnit")} note={<Badge provenance={rmr.rmr.provenance} />} />
            <p className={styles["small"]}>{t("energy.restingBasis")}</p>
            {rmr.rmr.extrapolated === true && <p className={styles["small"]}>{t("energy.extrapolated")}</p>}
          </>
        )}
        {rmr.status === "invalid" && (
          <div role="alert">
            <Callout flat>
              {t("energy.formulaRefuses")}. {t("energy.formulaRefusesBody")}
            </Callout>
          </div>
        )}
        <p className={styles["small"]}>{t("energy.restingBody")}</p>
    </Card>
  );
}

function ObservedCard({ observed, locale }: { readonly observed: Observed; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
        <h2 className={styles["heading"]}>{t("energy.observed")}</h2>
        {observed.status === "ok" && (
          <>
            <Metric size="display" value={formatNumber(observed.tdee.value, locale, 0)} unit={t("energy.kcalDayUnit")} note={<Badge provenance={observed.tdee.provenance} />} />
            <Facts
              layout="grid"
              items={[
                { label: t("energy.obs.window"), value: fill(t("energy.obs.days"), { days: observed.counts.windowDays }) },
                { label: t("energy.obs.weighIns"), value: String(observed.counts.weighIns) },
                { label: t("energy.obs.diaryDays"), value: String(observed.counts.diaryDays) },
                { label: t("energy.obs.slope"), value: `${formatSigned(observed.slope.value * 7, locale, 2)} kg` },
                ...(observed.tdee.uncertainty?.kind === "sigma"
                  ? [{ label: t("energy.obs.sigma"), value: `±${fill(t("energy.kcalValue"), { value: formatNumber(observed.tdee.uncertainty.sigma, locale, 0) })}` }]
                  : []),
              ]}
            />
            {observed.tdee.uncertainty?.kind === "sigma" && <p className={styles["small"]}>{t("energy.observedSigmaNote")}</p>}
          </>
        )}
        {observed.status === "invalid" && (
          <div role="alert">
            <Callout flat>
              {t("energy.observedInvalid")}. {t("energy.observedInvalidBody")}
            </Callout>
          </div>
        )}
        {observed.status === "unreadable" && (
          <div role="alert">
            <Callout flat>
              {t("energy.observedUnreadable")}. {t("energy.observedUnreadableBody")}
            </Callout>
          </div>
        )}
        <p className={styles["small"]}>{t("energy.observedBody")}</p>
    </Card>
  );
}

type Translate = (key: keyof (typeof PROGRESS_MESSAGES)["it"]) => string;

/** Where the exercise of the window comes from: one row per counted source; the Compendium row names its codes (the source of the number). */
function sourceRows(factorial: Extract<Factorial, { readonly status: "ok" }>, t: Translate, locale: string) {
  const { runningModel, device, compendium } = factorial.sessions;
  const rows: { readonly label: string; readonly value: string; readonly note?: string }[] = [];
  if (runningModel > 0) rows.push({ label: t("energy.src.model"), value: String(runningModel) });
  if (device > 0) rows.push({ label: t("energy.src.device"), value: String(device) });
  if (compendium > 0) {
    const codes = factorial.codes
      .map((c) => fill(t(c.sessions > 1 ? "energy.codeItemTimes" : "energy.codeItem"), { code: c.code, met: formatNumber(c.met, locale, 1, 1), count: c.sessions }))
      .join(", ");
    rows.push({ label: t("energy.src.compendium"), value: String(compendium), note: codes });
  }
  return rows;
}

/**
 * The factorial need (SCI-EN-06 factorial): a comparison beside the observed one, never the goal. One key figure, the four components
 * as tiles (every one is an estimate: the badge says it once; the rest is the figure of the «At rest» card, so it points there), and the sources of the exercise in a closed section.
 */
function FactorialCard({ factorial, restShown, locale }: { readonly factorial: Factorial; readonly restShown: boolean; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const kcal = (value: number): string => formatNumber(value, locale, 0);
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("energy.factorial")}</h2>
      {factorial.status === "ok" && (
        <>
          <Metric
            size="display"
            value={kcal(factorial.tdee)}
            unit={t("energy.kcalDayUnit")}
            note={
              <>
                <Badge provenance="derived" />
                <span>{fill(t("energy.factorialDays"), { days: factorial.days })}</span>
              </>
            }
          />
          <Facts
            layout="grid"
            items={[
              { label: t("energy.fct.rest"), value: restShown ? t("energy.fct.restSame") : kcal(factorial.tdee - factorial.neat - factorial.eat - factorial.tef) },
              { label: t("energy.fct.neat"), value: kcal(factorial.neat) },
              { label: t("energy.fct.eat"), value: kcal(factorial.eat) },
              { label: t("energy.fct.tef"), value: kcal(factorial.tef) },
            ]}
          />
          {factorial.sessions.uncounted > 0 && (
            <Callout flat>
              {fill(t("energy.factorialUncounted"), { count: factorial.sessions.uncounted })}
            </Callout>
          )}
          <Disclosure flush title={t("energy.factorialHow")}>
            {sourceRows(factorial, t, locale).length === 0 ? (
              <p className={styles["small"]}>{t("energy.factorialExerciseNone")}</p>
            ) : (
              <Facts items={sourceRows(factorial, t, locale)} />
            )}
            {factorial.sessions.compendium > 0 && (
              <p className={styles["small"]}>
                {t("energy.factorialCompendiumNote")}
                {factorial.effortRange !== null && ` ${fill(t("energy.factorialEffort"), { low: kcal(factorial.effortRange.low), high: kcal(factorial.effortRange.high) })}`}
              </p>
            )}
          </Disclosure>
        </>
      )}
      {factorial.status === "disabled" && <Callout flat>{t("energy.factorialDisabled")}</Callout>}
      {factorial.status === "invalid" && (
        <div role="alert">
          <Callout flat>{t("energy.factorialInvalid")}</Callout>
        </div>
      )}
      {factorial.status === "unreadable" && (
        <div role="alert">
          <Callout flat>
            {t("energy.observedUnreadable")}. {t("energy.observedUnreadableBody")}
          </Callout>
        </div>
      )}
      <p className={styles["small"]}>{t("energy.factorialBody")}</p>
    </Card>
  );
}

/**
 * The energy goal. The number that counts lives in ONE place, the limits of the Meal Plan: this card shows it, and offers the
 * suggestion of the observed need as a one-tap confirmation that is written THERE (source «derived»). It never keeps a number of its own.
 */
function TargetCard({ runtime, target, saved, observed, locale }: { readonly runtime: AppRuntime; readonly target: Target; readonly saved: NutritionTargetsLookup; readonly observed: Observed; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ readonly text: string; readonly error: boolean } | null>(null);
  const limit = saved.status === "ok" ? kcalReference(saved.targets) : null;
  const suggestion = target.status === "ok" ? Math.round(target.kcalPerDay) : null;

  const adopt = async (): Promise<void> => {
    if (suggestion === null) return;
    setBusy(true);
    const current = saved.status === "ok" ? { limits: saved.targets, kcalSource: saved.kcalSource } : { limits: {}, kcalSource: null };
    const written = await adoptKcalSuggestion(runtime.data.ctx, current, suggestion);
    setBusy(false);
    setMessage(written.ok ? { text: t("energy.adopted"), error: false } : { text: fill(t("energy.adoptFailed"), { reason: written.error }), error: true });
  };

  return (
    <Card>
      <h2 className={styles["heading"]}>{t("energy.target")}</h2>
      {limit !== null && (
        <>
          <Metric
            size="display"
            value={formatNumber(limit, locale, 0)}
            unit={t("energy.kcalDayUnit")}
            note={
              <>
                <span>{t("energy.savedLimit")}</span>
                {saved.status === "ok" && saved.kcalSource === "derived" && <Badge provenance="derived" />}
              </>
            }
          />
          <p className={styles["small"]}>{t(saved.status === "ok" && saved.kcalSource === "derived" ? "energy.savedDerived" : "energy.savedDeclared")}</p>
        </>
      )}
      {limit === null && target.status === "ok" && (
        <>
          <Metric size="display" value={formatNumber(target.kcalPerDay, locale, 0)} unit={t("energy.kcalDayUnit")} note={<Badge provenance="derived" />} />
          <p className={styles["small"]}>{t("energy.targetBody")}</p>
          <Facts items={[{ label: t("energy.choice"), value: fill(t("energy.kcalValue"), { value: formatSigned(target.offsetKcal, locale, 0) }) }]} />
        </>
      )}
      {limit !== null && target.status === "ok" && suggestion !== null && limit !== suggestion && (
        <Facts
          items={[
            { label: t("energy.suggestedLabel"), value: fill(t("energy.kcalValue"), { value: formatNumber(suggestion, locale, 0) }) },
            { label: t("energy.choice"), value: fill(t("energy.kcalValue"), { value: formatSigned(target.offsetKcal, locale, 0) }) },
          ]}
        />
      )}
      {suggestion !== null && limit !== suggestion && (
        <ActionBar
          primary={
            <Button variant="tonal" busy={busy} onClick={() => void adopt()}>
              {t(limit === null ? "energy.adopt" : "energy.adoptUpdate")}
            </Button>
          }
        />
      )}
      {message !== null && (
        <p className={styles["small"]} role={message.error ? "alert" : "status"}>
          {message.text}
        </p>
      )}
      {target.status === "no-goal" && <Callout flat>{t("energy.targetNoGoal")}</Callout>}
      {target.status === "no-tdee" && (observed.status === "insufficient" ? <DataMeters counts={observed.counts} /> : <Callout flat>{t("energy.targetNoTdee")}</Callout>)}
    </Card>
  );
}

/** What the goal waits for, as two bars filling up and the one-tap way to feed each: the wait is a task, not a notice. */
function DataMeters({ counts }: { readonly counts: Extract<Observed, { status: "insufficient" }>["counts"] }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const rows = [
    { id: "w", label: t("energy.meterWeighIns"), have: counts.weighIns, need: counts.needWeighIns, to: "/checkin", action: t("energy.logWeight") },
    { id: "d", label: t("energy.meterDiary"), have: counts.diaryDays, need: counts.needDiaryDays, to: "/meals?view=day", action: t("energy.logMeals") },
  ];
  return (
    <div className={styles["meters"]}>
      <p className={styles["small"]}>{t("energy.needData")}</p>
      {rows.map((row) => (
        <div key={row.id} className={styles["meter"]}>
          <span className={styles["meterLabel"]}>{row.label}</span>
          <span className={styles["meterValue"]}>{fill(t("energy.meterOf"), { have: row.have, need: row.need })}</span>
          <span
            className={styles["meterBar"]}
            role="progressbar"
            aria-label={row.label}
            aria-valuemin={0}
            aria-valuemax={row.need}
            aria-valuenow={Math.min(row.have, row.need)}
            style={{ "--share": row.need <= 0 ? 1 : Math.min(1, row.have / row.need) } as CSSProperties}
          />
          {row.have < row.need && (
            <Link className={buttonClassName("text")} to={row.to}>
              {row.action}
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}

function Method({ id }: { readonly id: MethodId }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const facts = METHODS[id];
  return (
    <section className={styles["method"]} aria-labelledby={`method-${id}`}>
      <h3 id={`method-${id}`} className={styles["methodTitle"]}>
        {id} · {t(`energy.method.${id}`)}
      </h3>
      <p className={styles["small"]}>{fill(t("energy.how.version"), { version: facts.version })}</p>
      <dl className={styles["terms"]}>
        <dt>{t("energy.how.equation")}</dt>
        <dd className={styles["equation"]}>{facts.equation}</dd>
        <dt>{t("energy.how.source")}</dt>
        <dd>
          <ul className={styles["references"]}>
            {facts.citations.map((c) => (
              <li key={c.pmid}>
                {c.text} · PMID {c.pmid} · doi:{c.doi}
              </li>
            ))}
          </ul>
        </dd>
        <dt>{t("energy.how.population")}</dt>
        <dd>{t(`energy.method.${id}.population`)}</dd>
        <dt>{t("energy.how.error")}</dt>
        <dd>{t(`energy.method.${id}.error`)}</dd>
        <dt>{t("energy.how.limits")}</dt>
        <dd>{t(`energy.method.${id}.limits`)}</dd>
        <dt>{t("energy.how.state")}</dt>
        <dd>{t(`energy.method.${id}.state`)}</dd>
        <dt>{t("energy.how.provenance")}</dt>
        <dd>{t(`energy.method.${id}.provenance`)}</dd>
      </dl>
    </section>
  );
}
