import { z } from "zod";

const KEY = "sinew.checkin.draft";

/** What is typed in the check-in form and not saved yet, kept as text exactly as typed. */
export const DraftSchema = z.object({
  day: z.string(),
  weight: z.string(),
  bodyFat: z.string(),
  note: z.string(),
  /** Absent in drafts saved before the protocol mark existed. */
  outOfProtocol: z.boolean().default(false),
  /** Absent in drafts saved before the wellness fields existed. */
  wellness: z.object({ sleepMinutes: z.string(), restingHeartRate: z.string(), hrv: z.string(), waterMl: z.string(), steps: z.string().default("") }).default({ sleepMinutes: "", restingHeartRate: "", hrv: "", waterMl: "", steps: "" }),
});

export type Draft = z.output<typeof DraftSchema>;

/** The unsaved form, or `null`. Storage can be blocked or hold something else: either way the form just starts clean. */
export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed = DraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: Draft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Not kept: the form still works, it only cannot be restored after a reload.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
