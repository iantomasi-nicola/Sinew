import { z } from "zod";
import type { References } from "./editor";

/*
  What is typed in the editor and not saved yet is kept on this device (one draft per workout, or one for a new one), read back through a
  schema and inside try/catch: storage can be blocked or hold something else, and then the form simply starts clean.
*/

const PREFIX = "sinew.training.draft.";
const REFERENCES_KEY = "sinew.training.references";

export const DraftSchema = z.object({
  title: z.string(),
  sport: z.string(),
  day: z.string(),
  startTime: z.string(),
  script: z.string(),
});

export type Draft = z.infer<typeof DraftSchema>;

/** The key of a draft: the workout's id, or `new`. */
export const draftKey = (id: string | undefined): string => `${PREFIX}${id ?? "new"}`;

export function loadDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = DraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveDraft(key: string, draft: Draft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Not kept: the form still works, it only cannot be restored after a reload.
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

const positive = z.number().finite().positive();
export const ReferencesSchema = z.object({
  paceSecondsPerKm: positive.optional(),
  ftpWatts: positive.optional(),
  hrBpm: positive.optional(),
  distancePaceSecondsPerKm: positive.optional(),
  secondsPerRep: positive.optional(),
  defaultRestSeconds: positive.optional(),
});

/**
 * The reference values the editor used to keep on this device only (before they became the synced `script_references` record, SNW-445):
 * read once to move them into the record; empty when none were saved or storage is unavailable.
 */
export function legacyReferences(): References {
  try {
    const raw = localStorage.getItem(REFERENCES_KEY);
    if (raw === null) return {};
    const parsed = ReferencesSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return {};
    const d = parsed.data;
    return {
      ...(d.paceSecondsPerKm === undefined ? {} : { paceSecondsPerKm: d.paceSecondsPerKm }),
      ...(d.ftpWatts === undefined ? {} : { ftpWatts: d.ftpWatts }),
      ...(d.hrBpm === undefined ? {} : { hrBpm: d.hrBpm }),
      ...(d.distancePaceSecondsPerKm === undefined ? {} : { distancePaceSecondsPerKm: d.distancePaceSecondsPerKm }),
      ...(d.secondsPerRep === undefined ? {} : { secondsPerRep: d.secondsPerRep }),
      ...(d.defaultRestSeconds === undefined ? {} : { defaultRestSeconds: d.defaultRestSeconds }),
    };
  } catch {
    return {};
  }
}

/** The values are in the record now: the device copy goes, so there is one place and no second source. */
export function dropLegacyReferences(): void {
  try {
    localStorage.removeItem(REFERENCES_KEY);
  } catch {
    // Nothing to remove.
  }
}
