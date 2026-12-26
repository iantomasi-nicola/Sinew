import { PageHeader, Section, Skeleton, Split } from "@sinew/ui";
import { lazy, Suspense } from "react";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { BackupReminder } from "../features/backup/BackupReminder";
import { Activity } from "../features/today/Activity";
import { Meals } from "../features/today/Meals";
import { TODAY_MESSAGES } from "../features/today/messages";
import { Shopping } from "../features/today/Shopping";
import styles from "../features/today/Today.module.css";
import { useReserved } from "../features/today/reserved";
import { Weight } from "../features/today/Weight";
import { useToday } from "../features/pantry/useKitchen";
import { SupplementsRow } from "../features/supplements/Row";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { dateTimeFormat } from "../i18n/intl";

/** The workout reads the whole log to know what is done: it is a chunk of its own, below the food, with its room kept while it arrives. */
const Workout = lazy(async () => ({ default: (await import("../features/today/Workout")).Workout }));
/** The week at a glance (chart and sentences) is a chunk of its own, last in the column, so it never pushes what comes before it. */
const Week = lazy(async () => ({ default: (await import("../features/today/Week")).Week }));

/**
 * Today: the screen that is opened and nothing else. Food first (what was eaten, the next meal, one tap to mark it), then the
 * workout, the weight, the shopping and, when connected, intervals.icu. Every part reads and fails on its own, so one broken
 * collection never blanks the page.
 */
export function Today() {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const date = dateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return (
    <>
      <PageHeader title={t("td.title")} subtitle={date} />
      <WithRuntime>{(runtime) => <Parts runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Parts({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(TODAY_MESSAGES);
  const today = useToday(runtime);
  const workoutRoom = useReserved("workout");
  return (
    <>
      <Split asideStart tiles aside={<Meals runtime={runtime} today={today} />}>
      <Suspense
        fallback={
          <Section title={t("td.workout")}>
            <div className={styles["workoutRoom"]} style={workoutRoom.room} aria-busy="true">
              <Skeleton height="100%" />
            </div>
          </Section>
        }
      >
        <Workout runtime={runtime} today={today} />
      </Suspense>
      <Weight runtime={runtime} today={today} />
      <SupplementsRow runtime={runtime} quiet />
      <Shopping runtime={runtime} />
      <Activity runtime={runtime} today={today} />
      <Suspense fallback={null}>
        <Week runtime={runtime} today={today} />
      </Suspense>
      </Split>
      {/* After the content, not before it: it is decided once the device has read its last change, and a line that arrives above the meals pushes them down. */}
      <BackupReminder runtime={runtime} />
    </>
  );
}
