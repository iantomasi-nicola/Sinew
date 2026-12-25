import { addDays, soreGroups, type IsoDate, type SorenessDay } from "@sinew/domain";
import { buttonClassName, Callout } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog, type Catalog } from "../../i18n/catalog";
import { fill, todayIso } from "../checkin/format";
import { readSorenessDays, SORENESS } from "../lifestyle/data";
import styles from "./Choose.module.css";
import { LIFESTYLE_MESSAGES, type LifestyleKey } from "../lifestyle/messages";

type Key = "sn.today" | "sn.yesterday" | "sn.note" | "sn.link";
const MESSAGES: Catalog<Key> = {
  it: {
    "sn.today": "Dolori segnati oggi: {groups}.",
    "sn.yesterday": "Dolori segnati ieri: {groups}.",
    "sn.note": "Lo ricordo solo qui: scegli tu come allenarti, Sinew non cambia l'allenamento.",
    "sn.link": "Vedi i dolori",
  },
  en: {
    "sn.today": "Soreness recorded today: {groups}.",
    "sn.yesterday": "Soreness recorded yesterday: {groups}.",
    "sn.note": "A reminder only: you decide how to train, Sinew does not change the workout.",
    "sn.link": "See soreness",
  },
};

/** The most recent soreness answer of today or yesterday that names groups. */
export function recentSoreness(days: ReadonlyMap<IsoDate, SorenessDay>, today: IsoDate): { readonly when: "today" | "yesterday"; readonly groups: readonly { readonly group: string; readonly level: number }[] } | null {
  for (const [when, day] of [["today", today], ["yesterday", addDays(today, -1)]] as const) {
    const record = days.get(day);
    if (record === undefined || !record.groupsKnown) continue;
    const groups = soreGroups(record);
    if (groups.length > 0) return { when, groups };
  }
  return null;
}

/**
 * Before choosing a workout: the soreness the person recorded today or yesterday, by group, as a plain reminder with a link. It never filters,
 * reorders or advises on the workout (no rule exists for that in the scientific register); with no soreness recorded it shows nothing.
 */
export function SorenessNote({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(MESSAGES);
  const l = useCatalog(LIFESTYLE_MESSAGES);
  const state = useCollection(runtime, SORENESS);
  const today = todayIso(runtime.data.ctx.now());
  const recent = useMemo(() => (state.status === "ready" ? recentSoreness(readSorenessDays(state.records).days, today) : null), [state, today]);
  if (recent === null) return null;
  const groups = recent.groups.map((g) => `${l(`sr.group.${g.group}` as LifestyleKey)} (${l(`sr.level.${g.level}` as LifestyleKey).toLowerCase()})`).join(", ");
  return (
    <div className={styles["soreNote"]}>
      <Callout>
        {fill(t(recent.when === "today" ? "sn.today" : "sn.yesterday"), { groups })} {t("sn.note")}
      </Callout>
      <Link to="/progress/soreness" className={buttonClassName("text")}>
        {t("sn.link")}
      </Link>
    </div>
  );
}
