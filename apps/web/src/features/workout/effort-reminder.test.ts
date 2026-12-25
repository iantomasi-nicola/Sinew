import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import type { Note, Notifier, Permission } from "../nutrition/reminders/notify";
import { saveEffort } from "../training/actions";
import { cancelEffortReminder, EFFORT_REMINDER_DELAY_MS, fireIfDue, readEffortReminderEnabled, readPending, scheduleEffortReminder, startEffortReminder, writeEffortReminderEnabled, type Scheduler } from "./effort-reminder";

const SESSION = "11111111-1111-4111-8111-111111111111";
const NOW = 1_800_000_000_000;

function notifier(permission: Permission): Notifier & { readonly shown: Note[] } {
  const shown: Note[] = [];
  return { shown, permission: () => permission, ask: async () => permission, show: async (note) => void shown.push(note) === undefined };
}

/** A scheduler that never waits: the test decides when the time comes. */
function fakeScheduler(): Scheduler & { readonly waits: number[]; fire(): void } {
  const jobs: Array<() => void> = [];
  const waits: number[] = [];
  return {
    waits,
    after: (ms, run) => {
      waits.push(ms);
      jobs.push(run);
      return () => void jobs.splice(jobs.indexOf(run), 1);
    },
    fire: () => jobs.splice(0).forEach((job) => job()),
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe("the effort reminder after a workout (SNW-5601)", () => {
  it("is off until the person turns it on, and then nothing is scheduled without it", () => {
    expect(readEffortReminderEnabled()).toBe(false);
    expect(scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: notifier("granted") })).toBe(false);
    expect(readPending()).toBeNull();
  });

  it("does not schedule when the browser has not granted notifications", () => {
    writeEffortReminderEnabled(true);
    for (const permission of ["default", "denied", "unsupported"] as const) {
      expect(scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: notifier(permission) })).toBe(false);
    }
    expect(readPending()).toBeNull();
  });

  it("schedules thirty minutes after the end and keeps the first moment when asked twice for the same session", () => {
    writeEffortReminderEnabled(true);
    const n = notifier("granted");
    expect(scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n })).toBe(true);
    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW + 600_000, notifier: n });
    expect(readPending()).toEqual({ sessionId: SESSION, dueAtMs: NOW + EFFORT_REMINDER_DELAY_MS });
  });

  it("rings once when due and the effort is still unsaid, with the screen of that session as the tap target", async () => {
    const test = await createTestRuntime();
    writeEffortReminderEnabled(true);
    const n = notifier("granted");
    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n });
    expect(await fireIfDue(test.runtime, n, NOW + EFFORT_REMINDER_DELAY_MS - 1)).toBe(false);
    expect(await fireIfDue(test.runtime, n, NOW + EFFORT_REMINDER_DELAY_MS)).toBe(true);
    expect(n.shown).toHaveLength(1);
    expect(n.shown[0]?.path).toBe(`/training/log/session/${SESSION}`);
    expect(readPending()).toBeNull();
    expect(await fireIfDue(test.runtime, n, NOW + 2 * EFFORT_REMINDER_DELAY_MS)).toBe(false);
    expect(n.shown).toHaveLength(1);
  });

  it("stays silent when the effort was said meanwhile, or when the permission was withdrawn or the switch turned off", async () => {
    const test = await createTestRuntime();
    writeEffortReminderEnabled(true);
    const n = notifier("granted");
    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n });
    await saveEffort(test.runtime.data.ctx, { id: SESSION, rpe: 6 });
    expect(await fireIfDue(test.runtime, n, NOW + EFFORT_REMINDER_DELAY_MS)).toBe(false);
    expect(readPending()).toBeNull();

    scheduleEffortReminder({ sessionId: "22222222-2222-4222-8222-222222222222", nowMs: NOW, notifier: n });
    expect(await fireIfDue(test.runtime, notifier("denied"), NOW + EFFORT_REMINDER_DELAY_MS)).toBe(false);
    expect(readPending()).toBeNull();

    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n });
    writeEffortReminderEnabled(false);
    expect(await fireIfDue(test.runtime, n, NOW + EFFORT_REMINDER_DELAY_MS)).toBe(false);
    expect(n.shown).toHaveLength(0);
  });

  it("cancelling drops only the pending reminder of that session", () => {
    writeEffortReminderEnabled(true);
    const n = notifier("granted");
    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n });
    cancelEffortReminder("22222222-2222-4222-8222-222222222222");
    expect(readPending()).not.toBeNull();
    cancelEffortReminder(SESSION);
    expect(readPending()).toBeNull();
  });

  it("the runner waits with the scheduler for what is pending and rings when it fires", async () => {
    const test = await createTestRuntime();
    writeEffortReminderEnabled(true);
    const n = notifier("granted");
    const scheduler = fakeScheduler();
    const clock = { now: NOW };
    scheduleEffortReminder({ sessionId: SESSION, nowMs: NOW, notifier: n });
    const stop = startEffortReminder(test.runtime, { notifier: n, scheduler, now: () => clock.now });
    await waitFor(() => expect(scheduler.waits).toEqual([EFFORT_REMINDER_DELAY_MS]));
    clock.now = NOW + EFFORT_REMINDER_DELAY_MS;
    scheduler.fire();
    await waitFor(() => expect(n.shown).toHaveLength(1));
    stop();
  });
});
