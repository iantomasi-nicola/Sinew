import { intakeSeries, type IsoDate } from "@sinew/domain";
import { Card, Metric, ProvenanceBadge, Section } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatSigned } from "../checkin/format";
import { useBodyData } from "../progress/data";
import { observedEnergy } from "../progress/energy";
import { PROGRESS_MESSAGES } from "../progress/messages";
import { ENERGY_TILE_MESSAGES } from "./energy-messages";
import styles from "./Today.module.css";

const ENERGY_HREF = "/energy";

/**
 * The need of the day and where the day stands against it (SNW-524): the daily need OBSERVED from weight and intake (SCI-EN-06 in its
 * identity form, the one the registry keeps for the goal), and what has been eaten so far minus that need. Both are figures the domain already
 * worked out. Steps and activities of intervals.icu are NOT added: the observed need already contains the movement the weight reflects, so adding
 * them would count it twice. Nothing is drawn while the need cannot be calculated (the Energy screen says what is missing), and the balance is
 * left out when nothing is logged today or when a food of today has no energy (a lower bound would pass for a balance).
 */
export function EnergyTile({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(ENERGY_TILE_MESSAGES);
  const p = useCatalog(PROGRESS_MESSAGES);
  const { locale } = useLocale();
  const state = useBodyData(runtime);
  const figures = useMemo(() => {
    if (state.status !== "ready") return null;
    const { data } = state;
    const observed = observedEnergy(
      data.weighIns.map((r) => r.weighIn),
      data.meals,
      data.foods,
      data.recipes,
      today,
    );
    if (observed.status !== "ok") return null;
    const eaten = intakeSeries(data.meals, today, today, data.foods, data.recipes);
    const kcal = eaten.ok ? eaten.value.days[0]?.totals?.nutrients.kcal : undefined;
    return { tdee: observed.tdee, balance: kcal !== undefined && kcal.coverage === 1 ? kcal.total - observed.tdee.value : null };
  }, [state, today]);
  if (figures === null) return null;
  return (
    <Section
      title={t("en.title")}
      action={
        <Link className={styles["noteLink"]} to={ENERGY_HREF}>
          {t("en.open")}
        </Link>
      }
    >
      <Card level="plain">
        <Metric
          size="figure"
          value={formatNumber(figures.tdee.value, locale, 0)}
          unit={p("energy.kcalDayUnit")}
          note={<ProvenanceBadge provenance={figures.tdee.provenance} label={p(`energy.provenance.${figures.tdee.provenance}`)} />}
        />
        {figures.balance !== null && <p className={styles["note"]}>{fill(t("en.balance"), { value: formatSigned(figures.balance, locale, 0) })}</p>}
      </Card>
    </Section>
  );
}
