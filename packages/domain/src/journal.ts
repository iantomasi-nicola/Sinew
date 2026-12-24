import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * The journal: free notes of a day, with tags. Many notes per day. It records what the person writes and nothing else:
 * no sentiment reading, no score, no inference. Search is plain text matching, tags are plain labels.
 * The one-line note of the check-in (`DailyWellness.note`) stays there; the journal does not copy it.
 */
export type JournalError = "invalid-id" | "invalid-day" | "invalid-text" | "invalid-tags" | "invalid-time";

export const JOURNAL_MAX_TEXT = 2000;
export const JOURNAL_MAX_TAGS = 8;
export const JOURNAL_MAX_TAG_LENGTH = 24;

export type JournalEntry = Readonly<{
  id: string;
  day: IsoDate;
  /** Clock time the note was written, `HH:MM`, when known; orders the notes of a day. */
  time?: string;
  text: string;
  /** Distinct, lower case, sorted. */
  tags: readonly string[];
}>;

export type JournalEntryInput = Readonly<{ id: string; day: IsoDate; time?: string; text: string; tags?: readonly string[] }>;

const TAG = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** `#Gara 10K ` → `gara`; `null` when what is left is not a valid label. One word: letters, digits, `-`, `_`. */
export function normalizeTag(raw: string): string | null {
  const tag = raw.trim().replace(/^#+/, "").toLowerCase();
  return tag.length > 0 && tag.length <= JOURNAL_MAX_TAG_LENGTH && TAG.test(tag) ? tag : null;
}

export function createJournalEntry(input: JournalEntryInput): Result<JournalEntry, JournalError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (typeof input.text !== "string") return err("invalid-text");
  const text = input.text.trim();
  if (text === "" || text.length > JOURNAL_MAX_TEXT) return err("invalid-text");
  if (input.time !== undefined && (typeof input.time !== "string" || !CLOCK.test(input.time))) return err("invalid-time");
  const raw = input.tags ?? [];
  if (!Array.isArray(raw) || raw.length > JOURNAL_MAX_TAGS) return err("invalid-tags");
  const tags = new Set<string>();
  for (const r of raw) {
    const tag = typeof r === "string" ? normalizeTag(r) : null;
    if (tag === null) return err("invalid-tags");
    tags.add(tag);
  }
  return ok(Object.freeze({ id: input.id, day: input.day, ...(input.time === undefined ? {} : { time: input.time }), text, tags: Object.freeze([...tags].sort()) }));
}

/** Newest day first; within a day the latest time first (a note without a time comes after the timed ones), then id so the order is stable. */
export function sortJournal(entries: readonly JournalEntry[]): readonly JournalEntry[] {
  return [...entries].sort((a, b) => (a.day === b.day ? (b.time ?? "").localeCompare(a.time ?? "") || a.id.localeCompare(b.id) : a.day < b.day ? 1 : -1));
}

const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export type JournalFilter = Readonly<{ query?: string; tag?: string; from?: IsoDate; to?: IsoDate }>;

/** Entries whose text or tags contain EVERY word of the query (accents and case ignored), with the tag and the day range applied. Sorted. */
export function searchJournal(entries: readonly JournalEntry[], filter: JournalFilter = {}): readonly JournalEntry[] {
  const words = fold(filter.query ?? "").split(/\s+/).filter((w) => w !== "");
  const tag = filter.tag === undefined ? null : normalizeTag(filter.tag);
  if (filter.tag !== undefined && tag === null) return [];
  const hits = entries.filter((e) => {
    if (tag !== null && !e.tags.includes(tag)) return false;
    if (filter.from !== undefined && e.day < filter.from) return false;
    if (filter.to !== undefined && e.day > filter.to) return false;
    const haystack = fold(`${e.text} ${e.tags.join(" ")}`);
    return words.every((w) => haystack.includes(w));
  });
  return sortJournal(hits);
}

/** How many entries use each tag, most used first, then alphabetical. */
export function tagCounts(entries: readonly JournalEntry[]): readonly Readonly<{ tag: string; count: number }>[] {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Days with at least one note among the `days` days ending on `to` (inclusive), and the window size: «9 days out of 30». */
export function journalCoverage(entries: readonly JournalEntry[], to: IsoDate, days: number): Readonly<{ written: number; days: number }> {
  const from = addDays(to, -(days - 1));
  const set = new Set(entries.filter((e) => e.day >= from && e.day <= to).map((e) => e.day));
  return { written: set.size, days };
}
