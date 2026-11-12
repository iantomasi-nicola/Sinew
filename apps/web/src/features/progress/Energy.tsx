import { kcalReference, type NutritionTargetsLookup } from "@sinew/data";
import type { IsoDate, Provenance } from "@sinew/domain";
import { ActionBar, Button, Callout, Card, Disclosure, ErrorState, Metric, PageHeader, ProvenanceBadge, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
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
  if (state.status === "failed") return <ErrorState title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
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

  return (
    <>
      {data.rejected > 0 && <p className={styles["small"]}>{fill(t("energy.rejected"), { count: data.rejected })}</p>}
      <div className={styles["metrics"]}>
        <RestingCard rmr={rmr} profileInvalid={data.profile.status === "invalid"} locale={locale} />
        <ObservedCard observed={observed} locale={locale} />
        <TargetCard runtime={runtime} target={target} saved={data.targets} locale={locale} />
        <FactorialCard factorial={factorial} locale={locale} />
      </div>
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

function Badge({ provenance }: { readonly provenance: Provenance }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return <ProvenanceBadge provenance={provenance} label={t(`energy.provenance.${provenance}`)} />;
}

function RestingCard({ rmr, profileInvalid, locale }: { readonly rmr: Rmr; readonly profileInvalid: boolean; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const navigate = useNavigate();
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
        {rmr.status === "no-profile" && (
          <>
            <Callout>{profileInvalid ? `${t("energy.profileInvalid")}. ${t("energy.profileInvalidBody")}` : `${t("energy.needProfile")}. ${t("energy.needProfileBody")}`}</Callout>
            <div>
              <Button variant="tonal" onClick={() => void navigate("/energy/profile")}>
                {t("energy.fillProfile")}
              </Button>
            </div>
          </>
        )}
        {rmr.status === "no-weight" && (
          <>
            <Callout>
              {t("energy.needWeight")}. {t("energy.needWeightBody")}
            </Callout>
            <div>
              <Button variant="tonal" onClick={() => void navigate("/checkin")}>
                {t("progress.toCheckin")}
              </Button>
            </div>
          </>
        )}
        {rmr.status === "no-age" && (
          <Callout>
            {t("energy.needAge")}. {t("energy.needAgeBody")}
          </Callout>
        )}
        {rmr.status === "invalid" && (
          <div role="alert">
            <Callout>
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
            {observed.tdee.uncertainty?.kind === "sigma" && (
              <p className={styles["small"]}>{fill(t("energy.observedSigma"), { sigma: formatNumber(observed.tdee.uncertainty.sigma, locale, 0) })}</p>
            )}
            <p className={styles["small"]}>
              {fill(t("energy.observedWindow"), { days: observed.counts.windowDays, weighIns: observed.counts.weighIns, diaryDays: observed.counts.diaryDays })}
            </p>
            <p className={styles["small"]}>{fill(t("energy.observedSlope"), { value: formatSigned(observed.slope.value * 7, locale, 2) })}</p>
          </>
        )}
        {observed.status === "insufficient" && (
          <Callout title={t("energy.observedWait")}>
            {fill(t("energy.observedWaitBody"), {
              days: observed.counts.windowDays,
              weighIns: observed.counts.weighIns,
              needWeighIns: observed.counts.needWeighIns,
              diaryDays: observed.counts.diaryDays,
              needDiaryDays: observed.counts.needDiaryDays,
            })}
          </Callout>
        )}
        {observed.status === "invalid" && (
          <div role="alert">
            <Callout>
              {t("energy.observedInvalid")}. {t("energy.observedInvalidBody")}
            </Callout>
          </div>
        )}
        {observed.status === "unreadable" && (
          <div role="alert">
            <Callout>
              {t("energy.observedUnreadable")}. {t("energy.observedUnreadableBody")}
            </Callout>
          </div>
        )}
        <p className={styles["small"]}>{t("energy.observedBody")}</p>
    </Card>
  );
}

type Translate = (key: keyof (typeof PROGRESS_MESSAGES)["it"]) => string;

/** Where the exercise of the window comes from, one source per counted kind; the Compendium names its codes (the source of the number). */
function exerciseLine(factorial: Extract<Factorial, { readonly status: "ok" }>, t: Translate, locale: string): string {
  const { runningModel, device, compendium } = factorial.sessions;
  const parts: string[] = [];
  if (runningModel > 0) parts.push(fill(t("energy.partModel"), { count: runningModel }));
  if (device > 0) parts.push(fill(t("energy.partDevice"), { count: device }));
  if (compendium > 0) {
    const list = factorial.codes
      .map((c) => fill(t(c.sessions > 1 ? "energy.codeItemTimes" : "energy.codeItem"), { code: c.code, met: formatNumber(c.met, locale, 1, 1), count: c.sessions }))
      .join(", ");
    parts.push(fill(t("energy.partCompendium"), { count: compendium, codes: fill(t(factorial.codes.length > 1 ? "energy.codeMany" : "energy.codeOne"), { list }) }));
  }
  return parts.length === 0 ? t("energy.factorialExerciseNone") : fill(t("energy.factorialExercise"), { parts: parts.join("; ") });
}

/** The factorial need (SCI-EN-06 factorial): a comparison beside the observed one, never the goal. Every component says it is estimated. */
function FactorialCard({ factorial, locale }: { readonly factorial: Factorial; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const kcal = (value: number): string => formatNumber(value, locale, 0);
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("energy.factorial")}</h2>
      {factorial.status === "ok" && (
        <>
          <Metric size="display" value={kcal(factorial.tdee)} unit={t("energy.kcalDayUnit")} note={<Badge provenance="derived" />} />
          <p className={styles["small"]}>{fill(t("energy.factorialDays"), { days: factorial.days, neat: kcal(factorial.neat), eat: kcal(factorial.eat), tef: kcal(factorial.tef) })}</p>
          <p className={styles["small"]}>{exerciseLine(factorial, t, locale)}</p>
          {factorial.sessions.compendium > 0 && (
            <p className={styles["small"]}>
              {t("energy.factorialCompendiumNote")}
              {factorial.effortRange !== null && ` ${fill(t("energy.factorialEffort"), { low: kcal(factorial.effortRange.low), high: kcal(factorial.effortRange.high) })}`}
            </p>
          )}
          {factorial.sessions.uncounted > 0 && <Callout>{fill(t("energy.factorialUncounted"), { count: factorial.sessions.uncounted })}</Callout>}
        </>
      )}
      {factorial.status === "no-steps" && <Callout title={t("energy.factorialNoSteps")}>{t("energy.factorialNoStepsBody")}</Callout>}
      {factorial.status === "no-rmr" && <Callout>{t("energy.factorialNoRmr")}</Callout>}
      {factorial.status === "disabled" && <Callout>{t("energy.factorialDisabled")}</Callout>}
      {factorial.status === "invalid" && (
        <div role="alert">
          <Callout>{t("energy.factorialInvalid")}</Callout>
        </div>
      )}
      {factorial.status === "unreadable" && (
        <div role="alert">
          <Callout>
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
function TargetCard({ runtime, target, saved, locale }: { readonly runtime: AppRuntime; readonly target: Target; readonly saved: NutritionTargetsLookup; readonly locale: string }) {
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
            label={t("energy.savedLimit")}
            value={formatNumber(limit, locale, 0)} unit={t("energy.kcalDayUnit")}
            {...(saved.status === "ok" && saved.kcalSource === "derived" ? { note: <Badge provenance="derived" /> } : {})}
          />
          <p className={styles["small"]}>{t(saved.status === "ok" && saved.kcalSource === "derived" ? "energy.savedDerived" : "energy.savedDeclared")}</p>
        </>
      )}
      {limit === null && target.status === "ok" && (
        <>
          <Metric size="display" value={formatNumber(target.kcalPerDay, locale, 0)} unit={t("energy.kcalDayUnit")} note={<Badge provenance="derived" />} />
          <p className={styles["small"]}>{fill(t("energy.targetBody"), { offset: formatSigned(target.offsetKcal, locale, 0) })}</p>
        </>
      )}
      {limit !== null && target.status === "ok" && suggestion !== null && limit !== suggestion && (
        <p className={styles["small"]}>{fill(t("energy.suggested"), { value: formatNumber(suggestion, locale, 0), offset: formatSigned(target.offsetKcal, locale, 0) })}</p>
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
      {target.status === "no-goal" && <Callout>{t("energy.targetNoGoal")}</Callout>}
      {target.status === "no-tdee" && <Callout>{t("energy.targetNoTdee")}</Callout>}
    </Card>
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
