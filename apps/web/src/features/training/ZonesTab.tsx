import type { PersonalRecord } from "@sinew/domain";
import { criticalSpeed } from "@sinew/science";
import { buttonClassName, Disclosure, EmptyState, ErrorState, Facts, List, ListItem, Metric, MetricGrid, ProvenanceBadge, Section } from "@sinew/ui";
import { Link } from "react-router";
import { clock } from "./editor";
import type { TrainingFormat } from "./format";
import { EFFORTS_MAX_SPAN_DAYS, effortsOf, effortsSpanDays } from "./records";
import shared from "./Training.module.css";

/**
 * Running domains and critical speed (SCI-TR-01 and SCI-TR-02), ONLY from the person's own best times and only through `@sinew/science`.
 * The heavy-severe boundary is the critical speed, fitted on at least three maximal efforts. The moderate-heavy boundary needs a measured
 * threshold (LT1, VT1 or GET) that Sinew has nowhere to store yet: it is said as «not available: a decision is needed», never replaced by a
 * percentage of maximum heart rate (the registry discards those).
 */
export function ZonesTab({ records, format }: { readonly records: readonly PersonalRecord[]; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const efforts = effortsOf(records);
  const fit = efforts.length >= 3 ? criticalSpeed(efforts.map((e) => e.effort)) : null;

  const addLink = (
    <Link className={buttonClassName("tonal")} to="/training/records?sheet=add">
      {t("rec.add")}
    </Link>
  );

  if (fit === null) {
    return (
      <EmptyState title={t("z.need")} action={addLink}>
        {tf("z.needBody", { count: String(efforts.length) })}
      </EmptyState>
    );
  }
  if (fit.status === "invalid") {
    return (
      <ErrorState title={t("z.invalid")}>
        <ul className={shared["history"]}>
          {fit.issues.map((issue, i) => (
            <li key={i} lang="en">
              {issue.message}
            </li>
          ))}
        </ul>
      </ErrorState>
    );
  }
  const { criticalSpeed: cs, dPrime, rSquared } = fit.value;
  const spanDays = effortsSpanDays(efforts);
  const secondsPerKm = 1000 / cs.value;
  const method = `${cs.method.id} v${String(cs.method.version)}`;

  return (
    <>
      <Section title={t("z.title")} description={t("z.lead")}>
        <MetricGrid label={t("z.title")}>
          <Metric label={t("z.cs")} value={clock(secondsPerKm)} unit="/km" note={<ProvenanceBadge provenance={cs.provenance} label={t(`p.${cs.provenance}`)} />} />
          <Metric label={t("z.speed")} value={fmt.number(cs.value * 3.6, 1)} unit="km/h" />
          <Metric label={t("z.dPrime")} value={fmt.number(dPrime.value, 0)} unit="m" note={<ProvenanceBadge provenance={dPrime.provenance} label={t(`p.${dPrime.provenance}`)} />} />
        </MetricGrid>
        {dPrime.value < 0 && <p className={shared["error"]}>{t("z.negativeDPrime")}</p>}
        {spanDays > EFFORTS_MAX_SPAN_DAYS && <p className={shared["muted"]}>{tf("z.span", { days: String(spanDays) })}</p>}
        <p className={shared["muted"]}>{tf("z.fit", { rsq: fmt.number(rSquared, 3), method })}</p>
      </Section>
      <Section title={t("z.domains")}>
        <List label={t("z.domains")}>
          <ListItem title={t("z.severe")} description={t("z.severeBody")} value={`${t("z.fasterThan")} ${clock(secondsPerKm)} /km`} valueNote={t("z.severeFrom")} />
          <ListItem title={t("z.heavy")} description={t("z.heavyBody")} value={`${t("z.upTo")} ${clock(secondsPerKm)} /km`} valueNote={t("z.heavyLower")} />
          <ListItem title={t("z.moderate")} description={t("z.moderateBody")} value={t("z.unavailable")} valueNote={t("z.needsDecision")} />
        </List>
        <p className={shared["muted"]}>{t("z.decision")}</p>
      </Section>
      <Disclosure title={t("z.used")} meta={String(efforts.length)}>
        <Facts items={efforts.map((e) => ({ label: `${e.subject} · ${fmt.day(e.day)}`, value: clock(e.effort.timeS) }))} />
        <p className={shared["muted"]}>{t("z.limits")}</p>
      </Disclosure>
      <p className={shared["muted"]}>{t("z.source")}</p>
    </>
  );
}
