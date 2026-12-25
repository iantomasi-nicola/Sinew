import type { IsoDate } from "./calendar";
import type { Provenance } from "./provenance";
import { err, ok, type Result } from "./result";

/**
 * The assistant's context: the smallest summary that answers a question, as the EXACT text that leaves the device, and the check of what
 * comes back. Pure: nothing here reads the archive, sends or writes.
 *
 * The rule that makes every figure traceable: the model never writes a number. The context gives each figure a reference (`N1`), the answer
 * names the reference (`{{N1}}`) and the app puts the figure there. An answer with a digit or a number word of its own is refused whole.
 */

export const ASSISTANT_CATEGORIES = ["nutrition", "training", "wellbeing", "body"] as const;
export type AssistantCategory = (typeof ASSISTANT_CATEGORIES)[number];

/** One figure of the summary, already written the way the person reads it. */
export type AssistantFact = Readonly<{
  category: AssistantCategory;
  /** What it is («Energia mangiata, media al giorno»). */
  label: string;
  /** The figure as shown («2.350 kcal»). It replaces the reference in the answer. */
  shown: string;
  /** What it rests on («6 giorni registrati su 7»). */
  basis: string;
  provenance: Provenance;
}>;

export type ReferencedFact = AssistantFact & Readonly<{ ref: string }>;

/** A journal note, sent only when the person ticks the notes. */
export type AssistantNote = Readonly<{ day: IsoDate; text: string }>;

export type AssistantWords = Readonly<{
  question: string;
  period: string;
  figures: string;
  notes: string;
  screen: string;
  /** Written when the period has no figure in the chosen categories. */
  noFigures: string;
}>;

export type AssistantRequest = Readonly<{
  question: string;
  /** The period in words, `null` for a question about a screen. */
  period: string | null;
  categories: readonly AssistantCategory[];
  facts: readonly AssistantFact[];
  notes: readonly AssistantNote[];
  /** Whether the person ticked the notes. Without it no note leaves, whatever `notes` holds. */
  includeNotes: boolean;
  /** What the app itself says about a screen: its name and its own texts. */
  screen: Readonly<{ name: string; texts: readonly string[] }> | null;
}>;

export type AssistantContext = Readonly<{
  /** The exact text to send. What the person sees in the preview is this same string. */
  text: string;
  facts: readonly ReferencedFact[];
  /** Notes in the text, and those left out by the size limit. */
  notesSent: number;
  notesLeftOut: number;
  /** The numbers the app's own description of a screen holds: the only ones an answer may repeat as they are. */
  literals: readonly string[];
}>;

export const ASSISTANT_MAX_QUESTION = 500;
/** All the notes together: a month of long notes would be a diary, not a summary. The newest are kept. */
export const ASSISTANT_MAX_NOTES_CHARS = 4000;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const NUMBER = /\p{N}+(?:[.,]\p{N}+)*/gu;

export function buildAssistantContext(request: AssistantRequest, words: AssistantWords): AssistantContext {
  const chosen = new Set(request.categories);
  const facts = request.facts.filter((f) => chosen.has(f.category)).map((f, i): ReferencedFact => ({ ...f, ref: `N${i + 1}` }));
  // The notes belong to wellbeing: they need that category AND their own tick.
  const allowed = request.includeNotes && chosen.has("wellbeing") ? [...request.notes].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)) : [];
  const notes: string[] = [];
  let used = 0;
  for (const note of allowed) {
    const line = `- ${note.day}: ${oneLine(note.text)}`;
    if (used + line.length > ASSISTANT_MAX_NOTES_CHARS) break;
    used += line.length;
    notes.push(line);
  }
  const texts = request.screen === null ? [] : request.screen.texts.map(oneLine).filter((t) => t !== "");
  const blocks: string[] = [`${words.question}: ${oneLine(request.question)}`];
  if (request.period !== null) blocks.push(`${words.period}: ${request.period}`);
  if (request.screen !== null) blocks.push([`${words.screen}: ${request.screen.name}`, ...texts.map((t) => `- ${t}`)].join("\n"));
  else blocks.push([`${words.figures}:`, ...(facts.length === 0 ? [words.noFigures] : facts.map((f) => `{{${f.ref}}} = ${f.shown} | ${f.label} | ${f.basis}`))].join("\n"));
  if (notes.length > 0) blocks.push([`${words.notes}:`, ...notes].join("\n"));
  return Object.freeze({
    text: blocks.join("\n\n"),
    facts: Object.freeze(facts),
    notesSent: notes.length,
    notesLeftOut: allowed.length - notes.length,
    literals: Object.freeze([...new Set(texts.flatMap((t) => t.match(NUMBER) ?? []))]),
  });
}

/**
 * About how many tokens a text is: a provider only counts them after the fact, so this is a rule of thumb (four letters to a token, every
 * digit and every sign one), rounded up. It is shown as «about», never as a price.
 */
export function estimateTokens(text: string): number {
  let letters = 0;
  let others = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    if (/\p{L}/u.test(ch)) letters += 1;
    else others += 1;
  }
  return (letters + ((4 - (letters % 4)) % 4)) / 4 + others;
}

export type AssistantTextError = "unsourced-number" | "unknown-reference";
/** A stretch of an answer: plain words, or a figure of the context. */
export type AssistantSegment = Readonly<{ text: string }> | Readonly<{ ref: string }>;

const REFERENCE = /\{\{\s*([A-Za-z]+\d+)\s*\}\}/g;

/*
  Numbers in letters, Italian and English, from ten up, percentages and multiples. The small ones («due», «sei», «one») are also everyday words
  (articles, verbs), so they are left to the instructions: a limit the documentation declares.
*/
const UNIT_IT = "(?:un|uno|due|tre|tré|quattro|cinque|sei|sette|otto|nove)";
const TEN_IT = `(?:dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette|diciotto|diciannove|venti|ventuno|ventotto|(?:trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta)|(?:venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta)${UNIT_IT}|(?:trent|quarant|cinquant|sessant|settant|ottant|novant)(?:uno|otto))`;
const HUNDRED_IT = `(?:due|tre|quattro|cinque|sei|sette|otto|nove)?cento(?:${TEN_IT}|${UNIT_IT})?`;
const TEN_EN = "(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?)";
const NUMBER_WORD = new RegExp(`(?<![\\p{L}\\p{N}])(?:${HUNDRED_IT}|${TEN_IT}|mille|(?:${UNIT_IT}|${TEN_IT}|${HUNDRED_IT})mila|${TEN_EN}|hundred|thousand|percent|doppio|triplo|twice|double|triple)(?![\\p{L}\\p{N}])|%`, "iu");

/** Splits one paragraph into words and figures, or says why it cannot be shown. */
export function readAssistantText(text: string, refs: ReadonlySet<string>, literals: readonly string[] = []): Result<readonly AssistantSegment[], AssistantTextError> {
  const segments: AssistantSegment[] = [];
  const known = new Set(literals);
  let from = 0;
  const words = (part: string): boolean => {
    if (part === "") return true;
    if ((part.match(NUMBER) ?? []).some((n) => !known.has(n))) return false;
    // A text that repeats a number of the screen's description may also carry its unit sign.
    if (known.size === 0 && NUMBER_WORD.test(part)) return false;
    segments.push({ text: part });
    return true;
  };
  for (const match of text.matchAll(REFERENCE)) {
    if (!words(text.slice(from, match.index))) return err("unsourced-number");
    const ref = (match[1] ?? "").toUpperCase();
    if (!refs.has(ref)) return err("unknown-reference");
    segments.push({ ref });
    from = match.index + match[0].length;
  }
  if (!words(text.slice(from))) return err("unsourced-number");
  return ok(Object.freeze(segments));
}
