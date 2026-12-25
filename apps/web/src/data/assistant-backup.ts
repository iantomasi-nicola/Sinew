import { ASSISTANT_COLLECTION, type BackupOptions } from "@sinew/data";

/** Whether the questions to the assistant go into the backup files: off until the person turns it on, on this device. */
const KEY = "sinew.assistant.backup";

export const assistantInBackups = (): boolean => localStorage.getItem(KEY) === "1";

export function setAssistantInBackups(on: boolean): void {
  if (on) localStorage.setItem(KEY, "1");
  else localStorage.removeItem(KEY);
}

/** For writing a file: the exchanges only if chosen. */
export const backupOptions = (): BackupOptions => ({ includeLocal: assistantInBackups() ? [ASSISTANT_COLLECTION] : [] });

/** For reading one: a file holds exchanges only because the person asked for them, so they come back. */
export const RESTORE_OPTIONS: BackupOptions = { includeLocal: [ASSISTANT_COLLECTION] };
