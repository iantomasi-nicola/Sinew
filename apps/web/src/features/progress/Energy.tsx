import type { IsoDate, Provenance } from "@sinew/domain";
import { Button, Card, ErrorState, ProvenanceBadge, Skeleton } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { Disclosure } from "../../components/Disclosure";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import page from "../../routes/Page.module.css";
import { fill, formatNumber, formatSigned, todayIso } from "../checkin/format";
import { useBodyData, type BodyData } from "./data";
import { energyTarget, observedEnergy, restingEnergy, type Observed, type Rmr, type Target } from "./energy";
import { METHODS, type MethodId } from "./methods";
import { PROGRESS_MESSAGES } from "./messages";
import styles from "./Progress.module.css";

/** Energy: the resting need, the need observed from weight and intake, and the goal built on it. Only what the registry defines. */
export function Energy() {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <>
      <h1 className={page["title"]}>{t("energy.title")}</h1>
      <WithRuntime>{(runtime) => <EnergyData runtime={runtime} />}</WithRuntime>
    </>
  );
}

function EnergyData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const state = useBodyData(runtime);
  if (state.status === "failed") return <ErrorState title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <EnergyView today={todayIso(runtime.data.ctx.now())} data={state.data} />;
}

function EnergyView({ today, data }: { readonly today: IsoDate; readonly data: BodyData }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const { locale } = useLocale();
  const profile = data.profile.status === "ok" ? data.profile.profile : null;
  const weighIns = useMemo(() => data.weighIns.map((r) => r.weighIn), [data.weighIns]);
  const rmr = useMemo(() => restingEnergy(profile, weighIns, today), [profile, weighIns, today]);
  const observed = useMemo(() => observedEnergy(weighIns, data.meals, data.foods, data.recipes, today), [weighIns, data, today]);
  const target = useMemo(() => energyTarget(observed, profile), [observed, profile]);

  return (
    <div className={page["stack"]}>
      {data.rejected > 0 && <p className={page["lead"]}>{fill(t("energy.rejected"), { count: data.rejected })}</p>}
      <div className={styles["metrics"]}>
        <RestingCard rmr={rmr} profileInvalid={data.profile.status === "invalid"} locale={locale} />
        <ObservedCard observed={observed} locale={locale} />
        <Card>
          <div className={styles["metric"]}>
            <h2 className={styles["heading"]}>{t("energy.factorial")}</h2>
            <p className={page["lead"]}>{t("energy.factorialBody")}</p>
          </div>
        </Card>
        <TargetCard target={target} locale={locale} />
      </div>
      <Link to="/energy/profile" className={styles["link"]}>
        {t("energy.editProfile")}
      </Link>
      <Disclosure title={t("energy.how")}>
        <p className={page["lead"]}>{t("energy.howLead")}</p>
        {(Object.keys(METHODS) as MethodId[]).map((id) => (
          <Method key={id} id={id} />
        ))}
        <p className={page["lead"]}>{t("energy.howNotActive")}</p>
      </Disclosure>
    </div>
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
      <div className={styles["metric"]}>
        <h2 className={styles["heading"]}>{t("energy.resting")}</h2>
        <p className={page["lead"]}>{t("energy.restingBody")}</p>
        {rmr.status === "ok" && (
          <>
            <p className={styles["figure"]}>{fill(t("energy.kcalDay"), { value: formatNumber(rmr.rmr.value, locale, 0) })}</p>
            <div className={styles["row"]}>
              <Badge provenance={rmr.rmr.provenance} />
            </div>
            <p className={styles["small"]}>{t("energy.restingBasis")}</p>
            {rmr.rmr.extrapolated === true && <p className={styles["small"]}>{t("energy.extrapolated")}</p>}
          </>
        )}
        {rmr.status === "no-profile" && (
          <>
            <p className={styles["small"]}>
              {profileInvalid ? `${t("energy.profileInvalid")}. ${t("energy.profileInvalidBody")}` : `${t("energy.needProfile")}. ${t("energy.needProfileBody")}`}
            </p>
            <div className={styles["row"]}>
              <Button variant="tonal" onClick={() => void navigate("/energy/profile")}>
                {t("energy.fillProfile")}
              </Button>
            </div>
          </>
        )}
        {rmr.status === "no-weight" && (
          <>
            <p className={styles["small"]}>
              {t("energy.needWeight")}. {t("energy.needWeightBody")}
            </p>
            <div className={styles["row"]}>
              <Button variant="tonal" onClick={() => void navigate("/checkin")}>
                {t("progress.toCheckin")}
              </Button>
            </div>
          </>
        )}
        {rmr.status === "no-age" && (
          <p className={styles["small"]}>
            {t("energy.needAge")}. {t("energy.needAgeBody")}
          </p>
        )}
        {rmr.status === "invalid" && (
          <p className={styles["small"]} role="alert">
            {t("energy.formulaRefuses")}. {t("energy.formulaRefusesBody")}
          </p>
        )}
      </div>
    </Card>
  );
}

function ObservedCard({ observed, locale }: { readonly observed: Observed; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
      <div className={styles["metric"]}>
        <h2 className={styles["heading"]}>{t("energy.observed")}</h2>
        <p className={page["lead"]}>{t("energy.observedBody")}</p>
        {observed.status === "ok" && (
          <>
            <p className={styles["figure"]}>{fill(t("energy.kcalDay"), { value: formatNumber(observed.tdee.value, locale, 0) })}</p>
            <div className={styles["row"]}>
              <Badge provenance={observed.tdee.provenance} />
            </div>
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
          <>
            <p className={styles["small"]}>{t("energy.observedWait")}</p>
            <p className={styles["small"]}>
              {fill(t("energy.observedWaitBody"), {
                days: observed.counts.windowDays,
                weighIns: observed.counts.weighIns,
                needWeighIns: observed.counts.needWeighIns,
                diaryDays: observed.counts.diaryDays,
                needDiaryDays: observed.counts.needDiaryDays,
              })}
            </p>
          </>
        )}
        {observed.status === "invalid" && (
          <p className={styles["small"]} role="alert">
            {t("energy.observedInvalid")}. {t("energy.observedInvalidBody")}
          </p>
        )}
        {observed.status === "unreadable" && (
          <p className={styles["small"]} role="alert">
            {t("energy.observedUnreadable")}. {t("energy.observedUnreadableBody")}
          </p>
        )}
      </div>
    </Card>
  );
}

function TargetCard({ target, locale }: { readonly target: Target; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <Card>
      <div className={styles["metric"]}>
        <h2 className={styles["heading"]}>{t("energy.target")}</h2>
        {target.status === "ok" && (
          <>
            <p className={styles["figure"]}>{fill(t("energy.kcalDay"), { value: formatNumber(target.kcalPerDay, locale, 0) })}</p>
            <div className={styles["row"]}>
              <Badge provenance="derived" />
            </div>
            <p className={styles["small"]}>{fill(t("energy.targetBody"), { offset: formatSigned(target.offsetKcal, locale, 0) })}</p>
          </>
        )}
        {target.status === "no-goal" && <p className={page["lead"]}>{t("energy.targetNoGoal")}</p>}
        {target.status === "no-tdee" && <p className={page["lead"]}>{t("energy.targetNoTdee")}</p>}
      </div>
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
