import { NUTRITION_TARGET_KEYS, type NutritionTargetKey } from "@sinew/data";
import { FILL_SHORT_TOLERANCE, type FillDay, type FillLimitsResult, type FillRef, type IsoDate, type NutrientKey } from "@sinew/domain";
import { List, ListItem, Section } from "@sinew/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import styles from "./MealPlan.module.css";

/** Most foods named one by one in a reason; the rest are counted (a week can have many). */
const NAMED = 3;

const isLimitKey = (key: NutrientKey): key is NutritionTargetKey => (NUTRITION_TARGET_KEYS as readonly string[]).includes(key);

interface Reason {
  readonly id: string;
  readonly title: ReactNode;
  readonly how: string;
}

/**
 * Why the days that end under their limit do: what the filling saw (portions already at the top of their range, a maximum that
 * cut them, a meal with no food of the role it needs) and the gesture that gets closer, each one a link to where it is done.
 * Days with the same reasons are grouped. Facts only: nothing is guessed, and a day that got there says nothing. The figures are
 * not repeated here (the list «after» already shows each day against its limit).
 */
export function FillWhy({ result, controls }: { readonly result: FillLimitsResult; readonly controls: Controls }) {
  const { format, data } = controls;
  const { t } = format;
  const groups = new Map<string, { readonly day: FillDay; readonly days: IsoDate[] }>();
  for (const day of result.days) {
    if (day.short.length === 0) continue;
    // Days with the same reasons (and the same emptiness) read as one.
    const key = JSON.stringify([day.why, day.empty.length === 0]);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { day, days: [day.day] });
    else group.days.push(day.day);
  }
  if (groups.size === 0) return null;

  const nameOf = (ref: FillRef): string => (ref.kind === "food" ? data.foods.get(ref.id)?.name : data.recipes.get(ref.id)?.name) ?? t("mp.unknownFood");
  const sheetOf = (ref: FillRef): string => (ref.kind === "food" ? `/foods/${ref.id}` : `/recipes/${ref.id}`);

  const reasonsOf = (day: FillDay): readonly Reason[] => {
    const out: Reason[] = [];
    const named = day.why.atMax.slice(0, NAMED);
    for (const ref of named) {
      out.push({ id: `max-${ref.kind}-${ref.id}`, title: <Link to={sheetOf(ref)}>{fill(t("fill.whyAtMax"), { name: nameOf(ref) })}</Link>, how: t("fill.whyAtMaxHow") });
    }
    const more = day.why.atMax.length - named.length;
    if (more > 0) out.push({ id: "max-more", title: <Link to="/foods">{fill(t("fill.whyAtMaxMore"), { count: String(more) })}</Link>, how: t("fill.whyAtMaxMoreHow") });
    for (const key of day.why.cappedBy) {
      if (!isLimitKey(key)) continue;
      const nutrient = t(`fill.n.${key}`);
      out.push({ id: `cap-${key}`, title: <Link to={controls.href({ sheet: "targets" })}>{fill(t("fill.whyCapped"), { nutrient })}</Link>, how: fill(t("fill.whyCappedHow"), { nutrient }) });
    }
    for (const missing of day.why.noCandidate) {
      const roles = missing.roles.map((role) => t(`fill.role.${role}`)).join(", ");
      out.push({ id: `role-${missing.slot}`, title: <Link to="/foods">{fill(t("fill.whyNoRole"), { meal: format.slot(missing.slot), roles })}</Link>, how: t("fill.whyNoRoleHow") });
    }
    if (out.length === 0) {
      // Nothing the filling can point at: either every meal was already full, or the empty ones found no room.
      out.push(
        day.empty.length === 0
          ? { id: "kept", title: t("fill.whyKept"), how: t("fill.whyKeptHow") }
          : { id: "room", title: t("fill.whyRoom"), how: t("fill.whyRoomHow") },
      );
    }
    return out;
  };

  const several = groups.size > 1;
  return (
    <Section title={t("fill.why")}>
      <p className={styles["muted"]}>{fill(t("fill.whyLead"), { pct: String(Math.round(FILL_SHORT_TOLERANCE * 100)) })}</p>
      {[...groups.values()].map(({ day, days }) => (
        <div key={days.join()}>
          {several && <p className={styles["muted"]}>{days.map((d) => format.dayLabel(d)).join(", ")}</p>}
          <List label={several ? days.map((d) => format.dayLabel(d)).join(", ") : t("fill.why")}>
            {reasonsOf(day).map((reason) => (
              <ListItem key={reason.id} title={reason.title} description={reason.how} />
            ))}
          </List>
        </div>
      ))}
    </Section>
  );
}
