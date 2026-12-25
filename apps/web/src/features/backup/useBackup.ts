import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { backupReminder, daysSinceBackup, readBackupState, snoozeBackupReminder, type BackupReminderReason, type BackupState } from "../../data/backup-state";
import type { AppRuntime } from "../../data/types";
import { updateStore as realUpdateStore } from "../../pwa/browser";
import type { UpdateStore } from "../../pwa/update-store";
import { browserKeyValue, type KeyValue } from "../../sync/browser";
import type { DataCoreKey } from "../../i18n/data-messages-core";

export interface BackupView {
  readonly state: BackupState;
  /** Whole days since the last backup, `null` when none. */
  readonly days: number | null;
  /** Why to ask for a backup now, `null` when not. */
  readonly reason: BackupReminderReason | null;
  /** The backup moment changed (a file was made): read it again. */
  readonly refresh: () => void;
  readonly snooze: () => void;
}

export interface BackupDeps {
  readonly kv?: KeyValue;
  readonly updates?: Pick<UpdateStore, "getSnapshot" | "subscribe">;
}

/** What the device knows about its own backups, and whether it is time to ask for one. The kv is read again on `refresh`. */
export function useBackup(runtime: AppRuntime, deps: BackupDeps = {}): BackupView {
  const kv = deps.kv ?? browserKeyValue();
  const updates = deps.updates ?? realUpdateStore;
  const [state, setState] = useState<BackupState>(() => readBackupState(kv));
  const [latest, setLatest] = useState<string | null>(null);
  const updateWaiting = useSyncExternalStore(updates.subscribe, () => updates.getSnapshot() === "ready");

  useEffect(() => {
    let current = true;
    void runtime.data.store.maxHlc().then((stamp) => current && setLatest(stamp));
    return () => {
      current = false;
    };
  }, [runtime, state]);

  const now = runtime.data.ctx.now();
  const reason = backupReminder({ state, now, latestStamp: latest, updateWaiting });
  const refresh = useCallback(() => setState(readBackupState(kv)), [kv]);
  const snooze = useCallback(() => {
    snoozeBackupReminder(kv, runtime.data.ctx.now());
    setState(readBackupState(kv));
  }, [kv, runtime]);
  return { state, days: daysSinceBackup(state, now), reason, refresh, snooze };
}

/** The line that says how old the last backup is. */
export function lastBackupKey(days: number | null): DataCoreKey {
  return days === null ? "bk.lastNever" : days === 0 ? "bk.last0" : days === 1 ? "bk.last1" : "bk.lastN";
}

export const REASON_KEY: Readonly<Record<BackupReminderReason, DataCoreKey>> = { never: "bk.askNever", stale: "bk.askStale", "before-update": "bk.askUpdate" };
