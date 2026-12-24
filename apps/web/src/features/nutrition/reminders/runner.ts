import { bodyMeasurementFromData, plannedWorkoutFromData, progressPhotoFromData, supplementFromData, supplementIntakeFromData } from "@sinew/data";
import { DEFAULT_MEAL_TIMES, dueReminders, isReminderOn, type DueReminder, type IsoDate, type LastDone, type Moment, type PlannedWorkout } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { readWeighIns, WEIGH_INS } from "../../checkin/records";
import { CHECKIN_SKIPS, readSkips } from "../../checkin/skips";
import { fill } from "../../pantry/format";
import { readRows } from "../../pantry/read";
import { momentOf, SUPPLEMENT_INTAKES, SUPPLEMENTS } from "../../supplements/useSupplements";
import { REMINDER_MESSAGES } from "./messages";
import { browserNotifier, type Note, type Notifier } from "./notify";
import { onSettingsChange, readLast, readSettings, writeLast } from "./settings";

export const REMINDER_TICK_MS = 30_000;

function noteOf(reminder: DueReminder, day: string): Note {
  const t = REMINDER_MESSAGES[document.documentElement.lang === "en" ? "en" : "it"];
  const tag = `${reminder.kind}-${day}-${reminder.clock}`;
  if (reminder.kind === "checkin") return { title: t["rem.note.checkin"], body: t["rem.note.checkinBody"], tag, path: "/checkin" };
  if (reminder.kind === "measures") return { title: t["rem.note.measures"], body: t["rem.note.measuresBody"], tag, path: "/checkin" };
  if (reminder.kind === "photos") return { title: t["rem.note.photos"], body: t["rem.note.photosBody"], tag, path: "/progress/photos" };
  if (reminder.kind === "runTest") return { title: t["rem.note.runTest"], body: t["rem.note.runTestBody"], tag, path: "/training" };
  if (reminder.kind === "supplements") return { title: fill(t["rem.note.supplements"], { clock: reminder.clock }), body: reminder.names.join(", "), tag, path: "/checkin/supplements" };
  return { title: fill(t["rem.note.preWorkout"], { time: reminder.startTime }), body: reminder.title, tag, path: "/training" };
}

const latest = (days: readonly IsoDate[]): IsoDate | null => days.reduce<IsoDate | null>((best, d) => (best === null || d > best ? d : best), null);

/**
 * When each periodic thing was last done, from the records, read only for what is turned on. Measures: a body measurement, or a weigh-in that carries a
 * body-fat reading (the scale's). Photos: a progress photo. The running test has no record: it is the day the person marked.
 */
async function readLastDone(runtime: AppRuntime, settings: ReturnType<typeof readSettings>, weighIns: Parameters<typeof readWeighIns>[0]): Promise<LastDone> {
  const { store } = runtime.data;
  const measured = settings.measures === null ? [] : [...readRows("body_measurements", await store.list("body_measurements"), bodyMeasurementFromData).items.map((m) => m.day), ...readWeighIns(weighIns).rows.filter((r) => r.weighIn.bodyFatPercent !== undefined).map((r) => r.weighIn.day)];
  const photos = settings.photos === null ? [] : readRows("progress_photos", await store.list("progress_photos"), progressPhotoFromData).items.map((p) => p.day);
  return { measures: latest(measured), photos: latest(photos), runTest: settings.lastTest };
}

/** Today's planned sessions, read only when the reminder before a session is on. */
async function readWorkouts(runtime: AppRuntime, settings: ReturnType<typeof readSettings>, day: IsoDate): Promise<readonly PlannedWorkout[]> {
  if (settings.preWorkout === null) return [];
  return readRows("planned_workouts", await runtime.data.store.list("planned_workouts"), plannedWorkoutFromData).items.filter((w) => w.day === day);
}

/** One look: shows what came due since the last one. The moment of the look is written first, so a failure never makes a reminder ring forever. */
export async function lookOnce(runtime: AppRuntime, notifier: Notifier, now: Moment): Promise<void> {
  const settings = readSettings();
  if (!isReminderOn(settings) || notifier.permission() !== "granted") return;
  const last = readLast();
  writeLast(now);
  if (last === null || (last.day === now.day && last.minutes >= now.minutes)) return;
  const { store } = runtime.data;
  const [supplements, intakes, weighIns, skips] = await Promise.all([store.list(SUPPLEMENTS), store.list(SUPPLEMENT_INTAKES), store.list(WEIGH_INS), store.list(CHECKIN_SKIPS)]);
  const [lastDone, workouts] = await Promise.all([readLastDone(runtime, settings, weighIns), readWorkouts(runtime, settings, now.day)]);
  const due = dueReminders(
    {
      settings,
      supplements: readRows(SUPPLEMENTS, supplements, supplementFromData).items,
      intakes: readRows(SUPPLEMENT_INTAKES, intakes, supplementIntakeFromData).items,
      meals: DEFAULT_MEAL_TIMES,
      checkinDone: readSkips(skips).skips.has(now.day) || readWeighIns(weighIns).rows.some((r) => r.weighIn.day === now.day),
      lastDone,
      workouts,
    },
    last,
    now,
  );
  for (const reminder of due) await notifier.show(noteOf(reminder, now.day));
}

/** Rings the reminders while the app is open. With none turned on there is no timer at all. Returns the function that stops it. */
export function startReminders(runtime: AppRuntime, notifier: Notifier = browserNotifier): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const look = (): void => void lookOnce(runtime, notifier, momentOf(runtime.data.ctx.now())).catch(() => undefined);
  const follow = (): void => {
    const on = isReminderOn(readSettings());
    if (on && timer === undefined) {
      timer = setInterval(look, REMINDER_TICK_MS);
      look();
    } else if (!on && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const stopSettings = onSettingsChange(follow);
  document.addEventListener("visibilitychange", look);
  follow();
  return () => {
    clearInterval(timer);
    stopSettings();
    document.removeEventListener("visibilitychange", look);
  };
}
