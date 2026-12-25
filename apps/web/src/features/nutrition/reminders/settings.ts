import { clockMinutes, isIsoDate, NO_REMINDERS, type IsoDate, type Moment, type ReminderSettings } from "@sinew/domain";
import { useSyncExternalStore } from "react";
import { z } from "zod";

/*
  The reminders are a choice of THIS device (the permission belongs to its browser), so they are kept here and not in the synced records:
  a phone and a tablet must not ring together because one was set up.
*/
const SETTINGS = "sinew.reminders";
const LAST = "sinew.reminders.last";
const CHANGED = "sinew:reminders";

const ClockSchema = z.string().refine((c) => clockMinutes(c) !== null);
const DaySchema = z.string().refine(isIsoDate);
const CadenceSchema = z.object({ everyDays: z.number().int().min(1).max(365), clock: ClockSchema, since: DaySchema }).nullable().default(null);
/** What older versions of this device kept has no periodic reminders: they default to off. */
const SettingsSchema = z.object({
  supplements: z.boolean(),
  checkin: ClockSchema.nullable(),
  /** `journal` and `soreness` are absent in what a device saved before they existed: off, like everything else by default. */
  journal: ClockSchema.nullable().default(null),
  soreness: ClockSchema.nullable().default(null),
  measures: CadenceSchema,
  health: CadenceSchema,
  photos: CadenceSchema,
  runTest: CadenceSchema,
  preWorkout: z.object({ leadMinutes: z.union([z.literal(60), z.literal(90), z.literal(120), z.literal(180)]), which: z.enum(["all", "hard-or-long"]) }).nullable().default(null),
});
const LastSchema = z.object({ day: DaySchema, minutes: z.number().int().min(0).max(1439) });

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

export const readSettings = (): ReminderSettings => (read(SETTINGS, SettingsSchema) as ReminderSettings | null) ?? NO_REMINDERS;

/**
 * The day of «test done», as old versions of this device kept it inside the settings (the register of running tests replaced it, SNW-4601).
 * Read only to move it into the register; never part of the settings any more.
 */
const LegacySchema = z.object({ lastTest: DaySchema });
export const readLegacyLastTest = (): IsoDate | null => (read(SETTINGS, LegacySchema)?.lastTest as IsoDate | undefined) ?? null;

/** Drops the old key and leaves every other setting as it was. `false` when the browser does not keep it. */
export function clearLegacyLastTest(): boolean {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SETTINGS) ?? "null");
    if (typeof stored !== "object" || stored === null) return true;
    const rest = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== "lastTest"));
    return write(SETTINGS, rest);
  } catch {
    return false;
  }
}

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
