import type { AppRuntime } from "../../data/types";
import { browserNotifier, type Note, type Notifier } from "../nutrition/reminders/notify";
import { EFFORTS } from "../training/load";

/*
  An optional notification thirty minutes after a saved workout, only while the effort is still unsaid (SNW-5601). Like the other reminders it is a
  choice of THIS device: the switch and the pending moment live in localStorage, never in the synced records. It rings only with the switch on AND the
  browser's permission granted at that moment; with the app closed nothing rings (the next opening shows it if it is due), as the other reminders say.
*/
export const EFFORT_REMINDER_DELAY_MS = 30 * 60_000;
const ENABLED = "sinew.effortReminder";
const PENDING = "sinew.effortReminder.pending";

export interface Pending {
  readonly sessionId: string;
  readonly dueAtMs: number;
}

/** What waits for a time: tests hand in their own so nothing real is waited for. `after` returns the function that cancels. */
export interface Scheduler {
  after(ms: number, run: () => void): () => void;
}
export const timerScheduler: Scheduler = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const readEffortReminderEnabled = (): boolean => get(ENABLED) === "1";
export const writeEffortReminderEnabled = (on: boolean): boolean => set(ENABLED, on ? "1" : null);

export function readPending(): Pending | null {
  try {
    const parsed: unknown = JSON.parse(get(PENDING) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return null;
    const { sessionId, dueAtMs } = parsed as { sessionId?: unknown; dueAtMs?: unknown };
    return typeof sessionId === "string" && typeof dueAtMs === "number" && Number.isFinite(dueAtMs) ? { sessionId, dueAtMs } : null;
  } catch {
    return null;
  }
}

/** Remembers that this session is to be asked in thirty minutes. `false` with the switch off or without the permission: nothing is kept. */
export function scheduleEffortReminder({ sessionId, nowMs, notifier }: { readonly sessionId: string; readonly nowMs: number; readonly notifier: Notifier }): boolean {
  if (!readEffortReminderEnabled() || notifier.permission() !== "granted") return false;
  if (readPending()?.sessionId === sessionId) return true;
  return set(PENDING, JSON.stringify({ sessionId, dueAtMs: nowMs + EFFORT_REMINDER_DELAY_MS }));
}

export function cancelEffortReminder(sessionId: string): void {
  if (readPending()?.sessionId === sessionId) set(PENDING, null);
}

const TEXT = {
  it: { title: "Quanto è stato duro l'allenamento?", body: "Un tocco per dire lo sforzo da 1 a 10." },
  en: { title: "How hard was the workout?", body: "One tap to say the effort from 1 to 10." },
} as const;

function noteOf(sessionId: string): Note {
  const text = TEXT[document.documentElement.lang === "en" ? "en" : "it"];
  return { title: text.title, body: text.body, tag: `effort-${sessionId}`, path: `/training/log/session/${sessionId}` };
}

/** If the pending one is due: rings when it is still wanted, and in every case forgets it (it never rings twice). `true` when a notification went out. */
export async function fireIfDue(runtime: AppRuntime, notifier: Notifier, nowMs: number): Promise<boolean> {
  const pending = readPending();
  if (pending === null || nowMs < pending.dueAtMs) return false;
  set(PENDING, null);
  if (!readEffortReminderEnabled() || notifier.permission() !== "granted") return false;
  if ((await runtime.data.store.list(EFFORTS)).some((record) => record.id === pending.sessionId)) return false;
  return notifier.show(noteOf(pending.sessionId));
}

/** Follows what is pending while the app is open: waits for its moment, and looks again when the page comes back. Returns the function that stops it. */
export function startEffortReminder(runtime: AppRuntime, options: { readonly notifier?: Notifier; readonly scheduler?: Scheduler; readonly now?: () => number } = {}): () => void {
  const { notifier = browserNotifier, scheduler = timerScheduler, now = () => runtime.data.ctx.now() } = options;
  let cancel: (() => void) | undefined;
  const look = (): void => {
    cancel?.();
    cancel = undefined;
    void fireIfDue(runtime, notifier, now())
      .catch(() => false)
      .then(() => {
        const pending = readPending();
        if (pending !== null && cancel === undefined) cancel = scheduler.after(Math.max(0, pending.dueAtMs - now()), look);
      });
  };
  document.addEventListener("visibilitychange", look);
  window.addEventListener("sinew:effort-reminder", look);
  look();
  return () => {
    cancel?.();
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("sinew:effort-reminder", look);
  };
}

/** Tells a running follower that something new is pending. */
export const announcePending = (): void => void window.dispatchEvent(new Event("sinew:effort-reminder"));
