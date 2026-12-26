import { normalizeName } from "@sinew/domain";
import { z } from "zod";

/** What the search remembers of a choice: enough to offer it again without looking anything up. */
const RecentSchema = z.object({ id: z.string().min(1), label: z.string().min(1), to: z.string().startsWith("/") });
export type Recent = z.infer<typeof RecentSchema>;

const KEY = "sinew.go.recent";
/** How many choices are kept. */
export const RECENT_MAX = 5;

/** Every word typed must be in the label, ignoring case and accents: «e caffe» finds «È caffè». */
export function matches(label: string, query: string): boolean {
  const words = normalizeName(query).split(" ").filter((w) => w !== "");
  if (words.length === 0) return true;
  const haystack = normalizeName(label);
  return words.every((w) => haystack.includes(w));
}

/** 0 when the label starts with what was typed, 1 when a word of it does, 2 otherwise: what the person means comes first. */
export function rank(label: string, query: string): 0 | 1 | 2 {
  const needle = normalizeName(query);
  if (needle === "") return 2;
  const haystack = normalizeName(label);
  if (haystack.startsWith(needle)) return 0;
  return haystack.split(" ").some((w) => w.startsWith(needle)) ? 1 : 2;
}

/** The remembered choices, newest first; a damaged or foreign value is ignored, never thrown. */
export function readRecents(storage: Pick<Storage, "getItem">): readonly Recent[] {
  try {
    const raw = storage.getItem(KEY);
    if (raw === null) return [];
    const parsed = z.array(RecentSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Puts a choice first (once), keeping the last few. A storage that refuses is not an error: the search still works, it just forgets. */
export function remember(storage: Pick<Storage, "getItem" | "setItem">, choice: Recent): void {
  const next = [choice, ...readRecents(storage).filter((r) => r.id !== choice.id)].slice(0, RECENT_MAX);
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full disk: nothing to do.
  }
}
