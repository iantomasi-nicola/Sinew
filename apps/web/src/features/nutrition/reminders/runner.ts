import { activityFromData, journalEntryFromData, sorenessDayFromData, supplementFromData, supplementIntakeFromData, workoutSessionFromData } from "@sinew/data";
import { addDays, DEFAULT_MEAL_TIMES, dueReminders, isReminderOn, type DueReminder, type IsoDate, type Moment } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { readWeighIns, WEIGH_INS } from "../../checkin/records";
import { todayIso } from "../../checkin/format";
import { readWellness, WELLNESS } from "../../checkin/wellness";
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
  if (reminder.kind === "supplements") return { title: fill(t["rem.note.supplements"], { clock: reminder.clock }), body: reminder.names.join(", "), tag, path: "/checkin/supplements" };
  if (reminder.kind === "journal") return { title: t["rem.note.journal"], body: t["rem.note.journalBody"], tag, path: "/progress/journal" };
  if (reminder.kind === "soreness") return { title: t["rem.note.soreness"], body: t["rem.note.sorenessBody"], tag, path: "/progress/soreness" };
  return { title: t["rem.note.checkin"], body: t["rem.note.checkinBody"], tag, path: "/checkin" };
}

const FEELINGS = ["mood", "energy", "stress", "sleepQuality"] as const;

/**
 * The two facts the lifestyle reminders need, read from what is stored and nothing else: has the person written something today, and is
 * there a reason to ask about soreness (a workout was logged yesterday and today's answer is not in yet). «Workout» here is any finished live
 * session or any activity of that day: no judgement of how hard it was, which would need the scientific register.
 */
async function lifestyleFacts(store: AppRuntime["data"]["store"], today: IsoDate): Promise<{ readonly journalDone: boolean; readonly sorenessAsk: boolean }> {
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
  const [supplements, intakes, weighIns, skips] = await Promise.all([store.list(SUPPLEMENTS), store.list(SUPPLEMENT_INTAKES), store.list(WEIGH_INS), store.list(CHECKIN_SKIPS)]);
  const due = dueReminders(
    {
      settings,
      supplements: readRows(SUPPLEMENTS, supplements, supplementFromData).items,
      intakes: readRows(SUPPLEMENT_INTAKES, intakes, supplementIntakeFromData).items,
      meals: DEFAULT_MEAL_TIMES,
      checkinDone: readSkips(skips).skips.has(now.day) || readWeighIns(weighIns).rows.some((r) => r.weighIn.day === now.day),
      ...(await lifestyleFacts(store, now.day)),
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
