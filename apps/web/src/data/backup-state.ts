import { z } from "zod";
import { hlcWall } from "@sinew/data";
import type { KeyValue } from "../sync/browser";

/*
  When the last full backup was made, and whether the reminder is snoozed. It is a fact about THIS device (the file went to
  this device's disk), so it lives with the device's own settings and is never synced. Read through a schema: anything else
  in that slot counts as «no backup yet» instead of breaking the screen.
*/

export const BACKUP_STATE_KEY = "sinew.backup";

/** After this many days without a backup, and with changes since, the reminder appears. */
export const BACKUP_DUE_DAYS = 14;
/** «Not now» hides the reminder for this many days. */
export const BACKUP_SNOOZE_DAYS = 3;

const DAY_MS = 86_400_000;

const StampMs = z.number().int().nonnegative().nullable();
export const BackupStateSchema = z.object({
  /** When the last backup file was created (device clock, epoch ms), `null` when none was. */
  lastBackupAt: StampMs,
  /** The reminder stays hidden until this moment, `null` when it is not snoozed. */
  snoozedUntil: StampMs,
});
export type BackupState = z.infer<typeof BackupStateSchema>;

const NONE: BackupState = { lastBackupAt: null, snoozedUntil: null };

export function readBackupState(kv: KeyValue): BackupState {
  const raw = kv.get(BACKUP_STATE_KEY);
  if (raw === null) return NONE;
  try {
    const parsed = BackupStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : NONE;
  } catch {
    return NONE;
  }
}

function write(kv: KeyValue, state: BackupState): void {
  kv.set(BACKUP_STATE_KEY, JSON.stringify(state));
}

/** A backup file was just created. */
export const recordBackup = (kv: KeyValue, now: number): void => write(kv, { lastBackupAt: now, snoozedUntil: null });

/** «Not now»: the reminder rests for `BACKUP_SNOOZE_DAYS`. */
export const snoozeBackupReminder = (kv: KeyValue, now: number): void => write(kv, { ...readBackupState(kv), snoozedUntil: now + BACKUP_SNOOZE_DAYS * DAY_MS });

export type BackupReminderReason = "never" | "stale" | "before-update";

export interface BackupReminderInput {
  readonly state: BackupState;
  readonly now: number;
  /** The newest stamp in the archive (`store.maxHlc()`), `null` for an empty archive: nothing to lose, nothing to remind. */
  readonly latestStamp: string | null;
  /** A new version of the app is waiting to be applied (it may migrate the data). */
  readonly updateWaiting: boolean;
}

/** Whole days since the last backup, `null` when there is none. Never negative (a clock moved back reads as today). */
export function daysSinceBackup(state: BackupState, now: number): number | null {
  return state.lastBackupAt === null ? null : Math.max(0, Math.floor((now - state.lastBackupAt) / DAY_MS));
}

/**
 * Whether to ask for a backup, and why; `null` for «all good». Pure.
 * - nothing stored: never;
 * - an update is waiting and there are changes not in any backup: ask, even if the last backup is recent;
 * - never backed up, or the last one is `BACKUP_DUE_DAYS` old with changes since: ask.
 * A snooze hides everything except the update case, which is the moment a backup matters most.
 */
export function backupReminder({ state, now, latestStamp, updateWaiting }: BackupReminderInput): BackupReminderReason | null {
  if (latestStamp === null) return null;
  const changedSince = state.lastBackupAt === null || hlcWall(latestStamp) > state.lastBackupAt;
  if (!changedSince) return null;
  if (updateWaiting) return "before-update";
  if (state.snoozedUntil !== null && now < state.snoozedUntil) return null;
  if (state.lastBackupAt === null) return "never";
  return (daysSinceBackup(state, now) ?? 0) >= BACKUP_DUE_DAYS ? "stale" : null;
}
