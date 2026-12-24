import { formatHlc } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "../test-support/runtime";
import { BACKUP_DUE_DAYS, BACKUP_SNOOZE_DAYS, BACKUP_STATE_KEY, backupReminder, daysSinceBackup, readBackupState, recordBackup, snoozeBackupReminder, type BackupState } from "./backup-state";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
/** An archive stamp written `daysAgo` days before NOW (the wall clock leads the stamp). */
const stamp = (daysAgo: number): string => formatHlc({ wall: NOW - daysAgo * DAY, counter: 0, node: "aaaa" });
const state = (lastBackupAt: number | null, snoozedUntil: number | null = null): BackupState => ({ lastBackupAt, snoozedUntil });

describe("backup state in the device settings", () => {
  it("reads nothing, garbage and wrong shapes as «no backup», never throws", () => {
    const kv = memoryKeyValue();
    expect(readBackupState(kv)).toEqual(state(null));
    for (const bad of ["not json", "[]", '{"lastBackupAt":"yesterday","snoozedUntil":null}', '{"lastBackupAt":-5,"snoozedUntil":null}', '{"lastBackupAt":1.5,"snoozedUntil":null}']) {
      kv.set(BACKUP_STATE_KEY, bad);
      expect(readBackupState(kv)).toEqual(state(null));
    }
  });

  it("keeps what was written, and a new backup lifts a snooze", () => {
    const kv = memoryKeyValue();
    snoozeBackupReminder(kv, NOW);
    expect(readBackupState(kv)).toEqual(state(null, NOW + BACKUP_SNOOZE_DAYS * DAY));
    recordBackup(kv, NOW);
    expect(readBackupState(kv)).toEqual(state(NOW));
  });

  it("counts whole days and never goes negative", () => {
    expect(daysSinceBackup(state(null), NOW)).toBeNull();
    expect(daysSinceBackup(state(NOW - 3 * DAY - 1000), NOW)).toBe(3);
    expect(daysSinceBackup(state(NOW + DAY), NOW)).toBe(0);
  });
});

describe("when to ask for a backup", () => {
  const ask = (s: BackupState, latestStamp: string | null, updateWaiting = false) => backupReminder({ state: s, now: NOW, latestStamp, updateWaiting });

  it("never asks for an empty archive", () => {
    expect(ask(state(null), null)).toBeNull();
    expect(ask(state(null), null, true)).toBeNull();
  });
  it("asks when data exists and no backup was ever made", () => {
    expect(ask(state(null), stamp(1))).toBe("never");
  });
  it("is quiet until the declared threshold, then asks only if something changed since", () => {
    expect(ask(state(NOW - (BACKUP_DUE_DAYS - 1) * DAY), stamp(0))).toBeNull();
    expect(ask(state(NOW - BACKUP_DUE_DAYS * DAY), stamp(0))).toBe("stale");
    // Old backup but nothing written since: a new file would hold the same data.
    expect(ask(state(NOW - 30 * DAY), stamp(31))).toBeNull();
  });
  it("a snooze hides the reminder, but not the one before an update", () => {
    const snoozed = state(null, NOW + DAY);
    expect(ask(snoozed, stamp(1))).toBeNull();
    expect(ask(snoozed, stamp(1), true)).toBe("before-update");
    expect(ask(state(NOW - 2 * DAY), stamp(1), true)).toBe("before-update");
    expect(ask(state(NOW - 2 * DAY), stamp(5), true)).toBeNull();
  });
  it("the snooze ends", () => {
    expect(ask(state(null, NOW - 1), stamp(1))).toBe("never");
  });
});
