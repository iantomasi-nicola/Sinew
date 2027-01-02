import type { IsoDate } from "@sinew/domain";
import { buttonClassName, EmptyState, ErrorState, List, ListItem, Section, Skeleton } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useIcuData, type IcuData } from "../icu/data";
import { useFormat } from "../icu/format";
import { ICU_CORE } from "../icu/messages-core";
import { useCredentials } from "../icu/useIcu";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { icuToday } from "./today";
import styles from "./Today.module.css";

const ICU_HREF = "/intervals";

/** Shown only when intervals.icu is connected on this device: nothing to ask of a person who does not use it. */
export function Activity({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const { state } = useCredentials(runtime);
  if (state.phase !== "ready" || state.credentials === null) return null;
  return <Connected runtime={runtime} today={today} />;
}

function Connected({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const state = useIcuData(runtime);
  const link = <Link className={buttonClassName("text")} to={ICU_HREF}>{t("td.icuOpen")}</Link>;
  if (state.status === "loading") {
    return (
      <Section title={t("td.activity")}>
        <Skeleton height="5rem" />
      </Section>
    );
  }
  if (state.status === "failed") {
    return (
      <Section title={t("td.activity")}>
        <ErrorState retry title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }
  return (
    <Section title={t("td.activity")} action={link}>
      <Rows data={state.data} today={today} />
    </Section>
  );
}

function Rows({ data, today }: { readonly data: IcuData; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useFormat(ICU_CORE);
  const shown = useMemo(() => icuToday(data.activities, data.steps, today), [data, today]);
  const when = (day: IsoDate): string => (day === today ? t("td.today") : format.day(day));
  const { activity, steps } = shown;
  return (
    <>
      {activity === null && steps === null ? (
        <EmptyState title={t("td.noActivity")}>{t("td.noActivityBody")}</EmptyState>
      ) : (
        <List plain label={t("td.activity")}>
          {activity !== null && (
            <ListItem
              title={format.sport(activity.sport)}
              description={[when(activity.day), activity.distanceMeters === undefined ? undefined : format.distance(activity.distanceMeters)].filter((part) => part !== undefined).join(" · ")}
              value={format.duration(activity.durationSeconds)}
            />
          )}
          {steps !== null && <ListItem title={t("td.steps")} description={`${when(steps.day)} · ${t("td.stepsNote")}`} value={format.number(steps.steps, 0)} />}
        </List>
      )}
      {data.unreadable > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(data.unreadable) })}</p>}
    </>
  );
}
