import { PageHeader, Section, Skeleton, Split } from "@sinew/ui";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { BackupReminder } from "../features/backup/BackupReminder";
import { Activity } from "../features/today/Activity";
import { Meals } from "../features/today/Meals";
import { TODAY_MESSAGES } from "../features/today/messages";
import { Shopping } from "../features/today/Shopping";
import styles from "../features/today/Today.module.css";
import { reservedRem, useReserved } from "../features/today/reserved";
import { Weight } from "../features/today/Weight";
import { useToday } from "../features/pantry/useKitchen";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { dateTimeFormat } from "../i18n/intl";

/** The workout reads the whole log to know what is done: it is a chunk of its own, below the food, with its room kept while it arrives. */
const loadWorkout = () => import("../features/today/Workout");
const Workout = lazy(async () => ({ default: (await loadWorkout()).Workout }));
/** The week at a glance (chart and sentences) is a chunk of its own, last in the column, so it never pushes what comes before it. */
const loadWeek = () => import("../features/today/Week");
const Week = lazy(async () => ({ default: (await loadWeek()).Week }));
/** The reminders (doses to take, low stock, what was missed) are a chunk of their own: they read the supplements, which the first visit does not need. */
/** The need of the day reads the weight, the diary and the profile: a chunk of its own, last, drawn only when the need can be calculated. */
const EnergyTile = lazy(async () => ({ default: (await import("../features/today/Energy")).EnergyTile }));
const Reminders = lazy(async () => ({ default: (await import("../features/today/Reminders")).Reminders }));
/** The two chunks start loading with the screen, before the meals are read, so waiting for the meals costs no download time. */
const preload = (): void => void Promise.all([loadWorkout(), loadWeek()]);

/**
 * Today: the screen that is opened and nothing else. Food first (what was eaten, the next meal, one tap to mark it), then the
 * workout, the weight, the shopping and, when connected, intervals.icu. Every part reads and fails on its own, so one broken
 * collection never blanks the page.
 */
export function Today() {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const date = dateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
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
  // The reminders come last from the data; on a device that has shown them before, their room is kept while the chunk arrives.
  const [remindersRoom] = useState(() => reservedRem("reminders"));
  // The meals column is the one whose height is not known before its data: it is read first and what follows is drawn after it, so a day with
  // a full plan (taller than the room kept for it) pushes nothing that is already on the screen. The chunks load meanwhile.
  const [mealsSettled, setMealsSettled] = useState(false);
  const settle = useCallback(() => setMealsSettled(true), []);
  useEffect(preload, []);
  return (
    <>
      <Split
        asideStart
        tiles
        aside={<Meals runtime={runtime} today={today} onSettled={settle} />}
      >
        {mealsSettled && (
          <>
            <Suspense
              fallback={
                <Section title={t("td.workout")}>
                  <div
                    className={styles["workoutRoom"]}
                    style={workoutRoom.room}
                    aria-busy="true"
                  >
                    <Skeleton height="100%" />
                  </div>
                </Section>
              }
            >
              <Workout runtime={runtime} today={today} />
            </Suspense>
            <Weight runtime={runtime} today={today} />
            <Suspense fallback={remindersRoom === null ? null : <div className={styles["remindersRoom"]} style={{ "--room": `${remindersRoom}rem` } as CSSProperties} aria-hidden="true" />}>
              <Reminders runtime={runtime} />
            </Suspense>
            <Shopping runtime={runtime} />
            <Activity runtime={runtime} today={today} />
            <Suspense fallback={null}>
              <Week runtime={runtime} today={today} />
              <EnergyTile runtime={runtime} today={today} />
            </Suspense>
          </>
        )}
      </Split>
      {/* After the content, not before it: it is decided once the device has read its last change, and a line that arrives above the meals pushes them down. */}
      {mealsSettled && <BackupReminder runtime={runtime} />}
    </>
  );
}
