import { clockMinutes, isIsoDate, NO_REMINDERS, type Moment, type ReminderSettings } from "@sinew/domain";
import { useSyncExternalStore } from "react";
import { z } from "zod";

/*
  The reminders are a choice of THIS device (the permission belongs to its browser), so they are kept here and not in the synced records:
  a phone and a tablet must not ring together because one was set up.
*/
const SETTINGS = "sinew.reminders";
const LAST = "sinew.reminders.last";
const CHANGED = "sinew:reminders";

const Clock = z.string().refine((c) => clockMinutes(c) !== null).nullable();
/** `journal` and `soreness` are absent in what a device saved before they existed: off, like everything else by default. */
const SettingsSchema = z.object({ supplements: z.boolean(), checkin: Clock, journal: Clock.default(null), soreness: Clock.default(null) });
const LastSchema = z.object({ day: z.string().refine(isIsoDate), minutes: z.number().int().min(0).max(1439) });

/** Storage can be blocked (private mode, policy) or hold something else: then there are no reminders, never an error. */
function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const readSettings = (): ReminderSettings => read(SETTINGS, SettingsSchema) ?? NO_REMINDERS;

/** `false` when this browser does not keep it. */
export function writeSettings(settings: ReminderSettings): boolean {
  const kept = write(SETTINGS, settings);
  window.dispatchEvent(new Event(CHANGED));
  return kept;
}

export const readLast = (): Moment | null => read(LAST, LastSchema) as Moment | null;
export const writeLast = (moment: Moment): boolean => write(LAST, moment);

function subscribe(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
export const onSettingsChange = subscribe;

/** The settings, live (also when another tab changes them). */
export function useReminderSettings(): ReminderSettings {
  const text = useSyncExternalStore(subscribe, () => JSON.stringify(readSettings()));
  return JSON.parse(text) as ReminderSettings;
}
