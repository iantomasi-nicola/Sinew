import { CAFFEINE_DAILY_SAFE_MG, CAFFEINE_SINGLE_SAFE_MG, supplementDoses, type SupplementDose } from "@sinew/science";
import { Callout, Card, ErrorState, Field, List, ListItem, PageHeader, Section, Skeleton, Split } from "@sinew/ui";
import { useState } from "react";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { parseDecimal } from "../../checkin/format";
import { fill, useFormat } from "../../pantry/format";
import type { AppRuntime } from "../../../data/types";
import { rangeText } from "../intervals";
import styles from "../Nutrition.module.css";
import { Sources, type Source } from "../Sources";
import { useLastWeight, type LastWeight } from "../useWeight";
import { EVIDENCE_MESSAGES } from "./messages";

const SOURCES: readonly Source[] = [
  { text: "Maughan et al., IOC consensus, Br J Sports Med 2018.", doi: "10.1136/bjsports-2018-099027" },
  { text: "EFSA, Safety of caffeine, 2015.", doi: "10.2903/j.efsa.2015.4102" },
];

/** `/meals/supplements`: the supplements with good evidence, with the doses of the studies for this weight. It informs, it never tells to take one. */
export function Evidence() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(EVIDENCE_MESSAGES);
  const last = useLastWeight(runtime);
  if (last === "failed") return <ErrorState retry title={t("ev.failed")}>{t("ev.failedBody")}</ErrorState>;
  return last === undefined ? <Skeleton height="12rem" /> : <Screen last={last} />;
}

function Screen({ last }: { readonly last: LastWeight | null }) {
  const t = useCatalog(EVIDENCE_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const held = last === null ? "" : locale === "it" ? String(last.kg).replace(".", ",") : String(last.kg);
  const [weight, setWeight] = useState(held);
  const kg = parseDecimal(weight);
  const doses = kg === null ? null : supplementDoses(kg);

  const when = (d: SupplementDose): string => (d.minutesBefore === null ? t("ev.weeks") : fill(t("ev.before"), { minutes: d.minutesBefore.low === d.minutesBefore.high ? String(d.minutesBefore.low) : `${String(d.minutesBefore.low)}–${String(d.minutesBefore.high)}` }));

  return (
    <>
      <PageHeader back={<BackLink to="/checkin/supplements">{t("ev.back")}</BackLink>} title={t("ev.title")} subtitle={t("ev.lead")} />
      <Split
        asideStart
        aside={
          <Card>
            <Field
              label={t("ev.weight")}
              name="weight"
              inputMode="decimal"
              autoComplete="off"
              hint={last !== null && weight === held ? fill(t("ev.weightFrom"), { day: format.day(last.day) }) : t("ev.weightHint")}
              {...(weight.trim() !== "" && doses?.status !== "ok" ? { error: t("ev.weightInvalid") } : {})}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </Card>
        }
      >
        {doses?.status === "ok" && (
          <Section title={t("ev.list")}>
            <List label={t("ev.list")}>
              {doses.value.map((d) => (
                <ListItem
                  key={d.id}
                  title={t(`ev.${d.id}`)}
                  description={
                    <>
                      <span>{when(d)}</span>
                      <span>{t(`ev.${d.id}.body`)}</span>
                      {d.id === "caffeine" && d.dose.high > CAFFEINE_SINGLE_SAFE_MG && <span className={styles["warn"]}>{fill(t("ev.caffeine.safe"), { single: String(CAFFEINE_SINGLE_SAFE_MG), daily: String(CAFFEINE_DAILY_SAFE_MG) })}</span>}
                    </>
                  }
                  value={rangeText(format, d.dose, d.dose.unit === "g" ? 1 : 0)}
                  valueNote={t(d.per === "day" ? "ev.perDay" : "ev.perDose")}
                />
              ))}
            </List>
          </Section>
        )}
        <Callout title={t("ev.food")}>{t("ev.risk")}</Callout>
        <Sources title={t("ev.sources")} items={SOURCES} />
      </Split>
    </>
  );
}
