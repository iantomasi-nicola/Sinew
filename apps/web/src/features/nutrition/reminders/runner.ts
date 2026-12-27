import { MEAL_TIMES_COLLECTION, activityFromData, bodyMeasurementFromData, healthMeasureFromData, journalEntryFromData, plannedWorkoutFromData, progressPhotoFromData, runTestFromData, sorenessDayFromData, supplementFromData, supplementIntakeFromData, workoutSessionFromData } from "@sinew/data";
import { addDays, clockMinutes, dosesOn, dueReminders, isIsoDate, isReminderOn, type DueReminder, type IsoDate, type LastDone, type Moment, type PlannedWorkout } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { readWeighIns, WEIGH_INS } from "../../checkin/records";
import { todayIso } from "../../checkin/format";
import { readWellness, WELLNESS } from "../../checkin/wellness";
import { CHECKIN_SKIPS, readSkips } from "../../checkin/skips";
import { fill } from "../../pantry/format";
import { readRows } from "../../pantry/read";
import { takeDoses } from "../../supplements/actions";
import { mealTimesOf, momentOf, SUPPLEMENT_INTAKES, SUPPLEMENTS } from "../../supplements/useSupplements";
import { latestTestDay, RUN_TESTS, RUN_TESTS_PATH } from "../../runtests/data";
import { migrateLastTest } from "./legacy-test";
import { REMINDER_MESSAGES } from "./messages";
import { browserNotifier, type Note, type Notifier } from "./notify";
import { onSettingsChange, readLast, readSettings, writeLast } from "./settings";

export const REMINDER_TICK_MS = 30_000;

function noteOf(reminder: DueReminder, day: string): Note {
  const t = REMINDER_MESSAGES[document.documentElement.lang === "en" ? "en" : "it"];
  const tag = `${reminder.kind}-${day}-${reminder.clock}`;
  if (reminder.kind === "measures") return { title: t["rem.note.measures"], body: t["rem.note.measuresBody"], tag, path: "/progress/measures" };
  if (reminder.kind === "health") return { title: t["rem.note.health"], body: t["rem.note.healthBody"], tag, path: "/progress/health" };
  if (reminder.kind === "photos") return { title: t["rem.note.photos"], body: t["rem.note.photosBody"], tag, path: "/progress/photos" };
  if (reminder.kind === "runTest") return { title: t["rem.note.runTest"], body: t["rem.note.runTestBody"], tag, path: RUN_TESTS_PATH };
  if (reminder.kind === "journal") return { title: t["rem.note.journal"], body: t["rem.note.journalBody"], tag, path: "/progress/journal" };
  if (reminder.kind === "soreness") return { title: t["rem.note.soreness"], body: t["rem.note.sorenessBody"], tag, path: "/progress/soreness" };
  if (reminder.kind === "supplements") return { title: fill(t["rem.note.supplements"], { clock: reminder.clock }), body: reminder.names.join(", "), tag, path: "/checkin/supplements", taken: { day, clock: reminder.clock, label: t["rem.note.taken"] } };
  if (reminder.kind !== "preWorkout") return { title: t["rem.note.checkin"], body: t["rem.note.checkinBody"], tag, path: "/checkin" };
  return { title: fill(t["rem.note.preWorkout"], { time: reminder.startTime }), body: reminder.title, tag, path: "/training" };
}

const latest = (days: readonly IsoDate[]): IsoDate | null => days.reduce<IsoDate | null>((best, d) => (best === null || d > best ? d : best), null);

/**
 * When each periodic thing was last done, from the records, read only for what is turned on. Measures: a body measurement, or a weigh-in that carries a
 * body-fat reading (the scale's). Health: any pressure, glucose or blood test. Photos: a progress photo. The running test: the latest one in the register of tests.
 */
async function readLastDone(runtime: AppRuntime, settings: ReturnType<typeof readSettings>, weighIns: Parameters<typeof readWeighIns>[0]): Promise<LastDone> {
  const { store } = runtime.data;
  const measured = settings.measures === null ? [] : [...readRows("body_measurements", await store.list("body_measurements"), bodyMeasurementFromData).items.map((m) => m.day), ...readWeighIns(weighIns).rows.filter((r) => r.weighIn.bodyFatPercent !== undefined).map((r) => r.weighIn.day)];
  const health = settings.health === null ? [] : readRows("health_measurements", await store.list("health_measurements"), healthMeasureFromData).items.map((m) => m.day);
  const photos = settings.photos === null ? [] : readRows("progress_photos", await store.list("progress_photos"), progressPhotoFromData).items.map((p) => p.day);
  const runTest = settings.runTest === null ? null : latestTestDay(readRows(RUN_TESTS, await store.list(RUN_TESTS), runTestFromData).items);
  return { measures: latest(measured), health: latest(health), photos: latest(photos), runTest };
}

/** Today's planned sessions, read only when the reminder before a session is on. */
async function readWorkouts(runtime: AppRuntime, settings: ReturnType<typeof readSettings>, day: IsoDate): Promise<readonly PlannedWorkout[]> {
  if (settings.preWorkout === null) return [];
  return readRows("planned_workouts", await runtime.data.store.list("planned_workouts"), plannedWorkoutFromData).items.filter((w) => w.day === day);
}

const FEELINGS = ["mood", "energy", "stress", "sleepQuality"] as const;

/**
 * The two facts the lifestyle reminders need, read from what is stored and nothing else: has the person written something today, and is
 * there a reason to ask about soreness (a workout was logged yesterday and today's answer is not in yet). «Workout» here is any finished live
 * session or any activity of that day: no judgement of how hard it was, which would need the scientific register.
 */
async function lifestyleFacts(store: AppRuntime["data"]["store"], settings: ReturnType<typeof readSettings>, today: IsoDate): Promise<{ readonly journalDone: boolean; readonly sorenessAsk: boolean }> {
  if (settings.journal === null && settings.soreness === null) return { journalDone: false, sorenessAsk: false };
  const [journal, wellness, soreness, sessions, activities] = await Promise.all([store.list("journal_entries"), store.list(WELLNESS), store.list("soreness_days"), store.list("workout_sessions"), store.list("activities")]);
  const yesterday = addDays(today, -1);
  const wrote = readRows("journal_entries", journal, journalEntryFromData).items.some((e) => e.day === today);
  const felt = readWellness(wellness).byDay.get(today);
  const answered = readRows("soreness_days", soreness, sorenessDayFromData).items.some((d) => d.day === today);
  const trained =
    readRows("workout_sessions", sessions, workoutSessionFromData).items.some((s) => todayIso(s.finishedAtMs) === yesterday) || readRows("activities", activities, activityFromData).items.some((a) => a.day === yesterday);
  return { journalDone: wrote || (felt !== undefined && FEELINGS.some((f) => felt[f] !== undefined)), sorenessAsk: trained && !answered };
}

/** One look: shows what came due since the last one. The moment of the look is written first, so a failure never makes a reminder ring forever. */
export async function lookOnce(runtime: AppRuntime, notifier: Notifier, now: Moment): Promise<void> {
  const settings = readSettings();
  if (!isReminderOn(settings) || notifier.permission() !== "granted") return;
  const last = readLast();
  writeLast(now);
  if (last === null || (last.day === now.day && last.minutes >= now.minutes)) return;
  const { store } = runtime.data;
  const [supplements, intakes, weighIns, skips, times] = await Promise.all([store.list(SUPPLEMENTS), store.list(SUPPLEMENT_INTAKES), store.list(WEIGH_INS), store.list(CHECKIN_SKIPS), store.list(MEAL_TIMES_COLLECTION)]);
  const [lastDone, workouts] = await Promise.all([readLastDone(runtime, settings, weighIns), readWorkouts(runtime, settings, now.day)]);
  const due = dueReminders(
    {
      settings,
      supplements: readRows(SUPPLEMENTS, supplements, supplementFromData).items,
      intakes: readRows(SUPPLEMENT_INTAKES, intakes, supplementIntakeFromData).items,
      meals: mealTimesOf(times),
      checkinDone: readSkips(skips).skips.has(now.day) || readWeighIns(weighIns).rows.some((r) => r.weighIn.day === now.day),
      lastDone,
      workouts,
      ...(await lifestyleFacts(store, settings, now.day)),
    },
    last,
    now,
  );
  for (const reminder of due) await notifier.show(noteOf(reminder, now.day));
}

/**
 * «Taken» on a notification: ticks the doses that were due at `clock` on `day` and still have no tick, the same ones the notification named. Only today
 * or yesterday counts (a notification left for days must not tick the past), and only a real day and time. Resolves with how many were ticked.
 */
export async function takeDosesAt(runtime: AppRuntime, day: unknown, clock: unknown, now: Moment): Promise<number> {
  if (typeof day !== "string" || !isIsoDate(day) || typeof clock !== "string" || clockMinutes(clock) === null) return 0;
  if (day !== now.day && momentOf(runtime.data.ctx.now() - 86_400_000).day !== day) return 0;
  const { store } = runtime.data;
  const [supplements, intakes, times] = await Promise.all([store.list(SUPPLEMENTS), store.list(SUPPLEMENT_INTAKES), store.list(MEAL_TIMES_COLLECTION)]);
  const doses = dosesOn(day, readRows(SUPPLEMENTS, supplements, supplementFromData).items, readRows(SUPPLEMENT_INTAKES, intakes, supplementIntakeFromData).items, mealTimesOf(times), now).filter((d) => d.clock === clock && d.intake === null);
  if (doses.length === 0) return 0;
  const written = await takeDoses(runtime.data.ctx, doses.map((d) => ({ supplementId: d.supplement.id, slot: d.slot })), day, now);
  return written.ok ? doses.length : 0;
}

/** Rings the reminders while the app is open. With none turned on there is no timer at all. Returns the function that stops it. */
export function startReminders(runtime: AppRuntime, notifier: Notifier = browserNotifier): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  // The old «test done» setting moves into the register of running tests first (a failure is tried again at the next start), so no look reads the register before it.
  const migrated = migrateLastTest(runtime).catch(() => false);
  const look = (): void => void migrated.then(() => lookOnce(runtime, notifier, momentOf(runtime.data.ctx.now()))).catch(() => undefined);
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
  // The service worker passes on a tap on «Taken» to the open page, which does the writing through the normal data layer.
  const onMessage = (event: MessageEvent<unknown>): void => {
    const message = event.data as { type?: unknown; day?: unknown; clock?: unknown } | null;
    if (message?.type === "sinew:take-doses") void takeDosesAt(runtime, message.day, message.clock, momentOf(runtime.data.ctx.now())).catch(() => undefined);
  };
  navigator.serviceWorker?.addEventListener("message", onMessage);
  document.addEventListener("visibilitychange", look);
  follow();
  return () => {
    clearInterval(timer);
    stopSettings();
    navigator.serviceWorker?.removeEventListener("message", onMessage);
    document.removeEventListener("visibilitychange", look);
  };
}
