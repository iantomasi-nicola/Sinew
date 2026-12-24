import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
  CI guardian for the translations. Every catalog of the app (the shared one, the data one and one per feature) is loaded
  and checked as a whole: same keys in Italian and English, same {placeholders}, no empty text, one/other plural pairs,
  no Italian words in the English text and no English words in the Italian text, no text left identical in both languages
  unless it is a name or a unit. A new catalog is found by itself (any messages.ts), so nobody has to remember to list it.
*/

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function catalogFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : catalogFiles(path);
    return /(^|-)messages\.ts$/.test(entry.name) ? [path] : [];
  });
}

type Texts = Readonly<Record<string, string>>;
interface Pair {
  readonly file: string;
  readonly it: Texts;
  readonly en: Texts;
}

async function loadPairs(): Promise<Pair[]> {
  const pairs: Pair[] = [];
  for (const path of catalogFiles(SRC)) {
    const module = (await import(/* @vite-ignore */ path)) as Record<string, unknown>;
    for (const value of Object.values(module)) {
      if (typeof value === "object" && value !== null && "it" in value && "en" in value) {
        const { it, en } = value as { it: unknown; en: unknown };
        if (typeof it === "object" && typeof en === "object" && it !== null && en !== null) pairs.push({ file: relative(SRC, path), it: it as Texts, en: en as Texts });
      }
    }
  }
  return pairs;
}

const holes = (text: string): string[] => (text.match(/\{[A-Za-z0-9_]+\}/g) ?? []).sort();

/** Function words that exist in only one of the two languages: finding one in the other language is a missed translation. */
const ITALIAN_WORDS = new Set(["il", "lo", "gli", "della", "dello", "delle", "degli", "dei", "nel", "nella", "nei", "sono", "una", "uno", "con", "che", "più", "ancora", "oppure", "questo", "questa", "hai", "puoi", "scegli", "salva", "annulla", "elimina", "riprova", "tutto", "tutti", "pasto", "pasti", "peso", "nessun", "nessuna", "dei", "sul", "sulla", "dal", "dalla", "alla", "allo", "ma", "anche", "già", "solo", "quando", "dopo", "prima"]);
const ENGLISH_WORDS = new Set(["the", "and", "with", "your", "you", "not", "for", "this", "that", "from", "are", "was", "has", "have", "will", "can", "cannot", "please", "try", "again", "save", "cancel", "delete", "nothing", "yet", "no", "of", "or", "to", "is", "it", "on", "an", "by"]);
/** Words that are the same in both languages or are loanwords the Italian interface uses on purpose. */
const SHARED_WORDS = new Set(["no", "it", "or", "to", "on", "an", "by", "save", "is", "can"]);

function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/\{[^}]*\}/g, " ").split(/[^a-zàèéìòùçñ']+/).filter((w) => w.length > 0);
}

const PROPER_NAMES = new Set(["Open Food Facts", "USDA FoodData Central"]);

/** Texts that legitimately read the same in both languages: names, units, symbols, numbers. */
function mayBeIdentical(text: string): boolean {
  const stripped = text.replace(/\{[^}]*\}/g, "").trim();
  if (stripped === "" || !/[A-Za-zÀ-ÿ]{3,}/.test(stripped.replace(/[A-Za-z]+\.[a-z]+/g, ""))) return true;
  return wordsOf(text).length <= 3 || PROPER_NAMES.has(stripped);
}

describe("translation catalogs", async () => {
  const pairs = await loadPairs();

  it("finds every feature catalog", () => {
    expect(pairs.length).toBeGreaterThanOrEqual(28);
    expect(new Set(pairs.map((p) => p.file)).size).toBeGreaterThanOrEqual(28);
  });

  it("has the same keys in both languages, none empty", () => {
    for (const { file, it: itTexts, en } of pairs) {
      expect(Object.keys(en).sort(), file).toEqual(Object.keys(itTexts).sort());
      for (const locale of [itTexts, en]) for (const [key, value] of Object.entries(locale)) expect(value.trim(), `${file} ${key}`).not.toBe("");
    }
  });

  it("keeps the same {placeholders} in both languages", () => {
    const wrong: string[] = [];
    for (const { file, it: itTexts, en } of pairs) {
      for (const key of Object.keys(itTexts)) if (holes(itTexts[key] ?? "").join() !== holes(en[key] ?? "").join()) wrong.push(`${file} ${key}`);
    }
    expect(wrong).toEqual([]);
  });

  it("has a one and an other form for every plural, in both languages, with the count in it", () => {
    const wrong: string[] = [];
    for (const { file, it: itTexts, en } of pairs) {
      for (const locale of [itTexts, en]) {
        for (const key of Object.keys(locale)) {
          // Only a text that carries the count is a plural; "area.other" is just the word "other".
          const counted = /\{[A-Za-z]+\}/.test(locale[key] ?? "");
          if (counted && key.endsWith(".one") && locale[key.replace(/\.one$/, ".other")] === undefined) wrong.push(`${file} ${key} has no .other`);
          if (counted && key.endsWith(".other") && locale[key.replace(/\.other$/, ".one")] === undefined) wrong.push(`${file} ${key} has no .one`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("has no Italian words in the English text", () => {
    const found: string[] = [];
    for (const { file, en } of pairs) {
      for (const [key, value] of Object.entries(en)) {
        const hit = wordsOf(value).filter((w) => ITALIAN_WORDS.has(w) && !ENGLISH_WORDS.has(w) && !SHARED_WORDS.has(w));
        if (hit.length > 0) found.push(`${file} ${key}: ${hit.join(",")} «${value}»`);
      }
    }
    expect(found).toEqual([]);
  });

  it("has no English function words in the Italian text", () => {
    const found: string[] = [];
    for (const { file, it: itTexts } of pairs) {
      for (const [key, value] of Object.entries(itTexts)) {
        const hit = wordsOf(value).filter((w) => ENGLISH_WORDS.has(w) && !ITALIAN_WORDS.has(w) && !SHARED_WORDS.has(w));
        if (hit.length > 0) found.push(`${file} ${key}: ${hit.join(",")} «${value}»`);
      }
    }
    expect(found).toEqual([]);
  });

  it("does not leave a sentence identical in both languages", () => {
    const same: string[] = [];
    for (const { file, it: itTexts, en } of pairs) {
      for (const [key, value] of Object.entries(itTexts)) if (value === en[key] && !mayBeIdentical(value)) same.push(`${file} ${key}: «${value}»`);
    }
    expect(same).toEqual([]);
  });
});
