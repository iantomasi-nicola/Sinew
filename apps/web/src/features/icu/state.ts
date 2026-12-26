import { z } from "zod";

/*
  What this device remembers about intervals.icu besides the credentials: when it last read, how it went, the choice to
  import weight, and a short report of the last read. It is a per-device convenience (localStorage, read through Zod, every
  access in try/catch): losing it only means the next read starts from «never». It holds no credentials and no personal
  numbers, only counts and one-line reasons.
*/

const KEY = "sinew.icu.state";

/** How far back activities and wellness are read, in days: the choices offered (the first is the default). */
export const PAST_DAY_CHOICES = [90, 180, 365, 730] as const;
export const DEFAULT_PAST_DAYS = 90;

export const SYNC_ERRORS = ["auth", "not-found", "rate-limited", "server", "http", "network", "timeout", "aborted", "invalid-json", "offline", "storage", "merge", "write"] as const;
export type SyncErrorKind = (typeof SYNC_ERRORS)[number];

const Line = z.object({ kind: z.string().max(32), reason: z.string().max(300) });
const Untranslated = z.object({ kind: z.string().max(32), icuId: z.string().max(64), reason: z.string().max(64), detail: z.string().max(300) });
const Count = z.number().int().nonnegative();

export const SummarySchema = z.object({
  read: z.object({ events: Count, activities: Count, wellness: Count }),
  written: z.object({ planned: Count, activities: Count, steps: Count, weighIns: Count, wellness: Count }),
  quarantinedCount: Count,
  quarantined: z.array(Line).max(30),
  untranslatedCount: Count,
  untranslated: z.array(Untranslated).max(60),
  conflicts: Count,
  missingRemote: Count,
});
export type Summary = z.infer<typeof SummarySchema>;

const StateSchema = z.object({
  lastAttemptAt: z.number().nullable(),
  lastOkAt: z.number().nullable(),
  lastError: z.enum(SYNC_ERRORS).nullable(),
  importWeight: z.boolean(),
  /** A value that is not one of the choices (an old or edited state) reads as the default. */
  pastDays: z.number().catch(DEFAULT_PAST_DAYS).transform((n) => (PAST_DAY_CHOICES.some((c) => c === n) ? n : DEFAULT_PAST_DAYS)),
  summary: SummarySchema.nullable(),
});
export type IcuState = z.infer<typeof StateSchema>;

export const EMPTY_STATE: IcuState = { lastAttemptAt: null, lastOkAt: null, lastError: null, importWeight: false, pastDays: DEFAULT_PAST_DAYS, summary: null };

export interface IcuStatus {
  readonly state: IcuState;
  readonly syncing: boolean;
}

function read(): IcuState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return EMPTY_STATE;
    const parsed = StateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

let current: IcuStatus | null = null;
const listeners = new Set<() => void>();

function emit(next: IcuStatus): void {
  current = next;
  for (const listener of listeners) listener();
}

/** The picture shared by every screen and by the automatic read; replaced (never mutated) on each change. */
export function getIcuStatus(): IcuStatus {
  current ??= { state: read(), syncing: false };
  return current;
}

export function subscribeIcuStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateIcuState(patch: Partial<IcuState>): void {
  const state = { ...getIcuStatus().state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Not kept: the screens still show it for this session.
  }
  emit({ ...getIcuStatus(), state });
}

export function setSyncing(syncing: boolean): void {
  emit({ ...getIcuStatus(), syncing });
}

/** Forget the memory of this module and read the device again (tests, and after a disconnect). */
export function resetIcuStatus(): void {
  current = null;
  for (const listener of listeners) listener();
}

export function clearIcuState(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
  resetIcuStatus();
}
