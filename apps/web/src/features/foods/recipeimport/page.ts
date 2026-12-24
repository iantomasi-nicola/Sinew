import { err, ok, recipeSourceFromUrl, type RecipeUrlError, type Result } from "@sinew/domain";
import { MEGABYTE, readTextUpTo } from "../../../net/read-text";
import { MAX_SOURCE_CHARS } from "./prompt";

/*
  Reading a recipe page from the browser. Only what the browser itself may reach: many sites refuse (CORS) and the content
  security policy of Sinew lists the hosts it talks to, so a refusal is the usual case and it is told, never hidden: the
  person pastes the text instead. What the page says is DATA; nothing here runs a script or follows an instruction.
*/

export type PageProblem = "blocked" | "not-ok" | "no-recipe" | "aborted";
export type LinkProblem = RecipeUrlError | PageProblem;

/** The most of a page that is looked at: a recipe page is a few hundred kilobytes at most. */
const MAX_HTML = 2_000_000;
/** The most of an answer that is downloaded; a longer page is not a recipe page. */
const MAX_ANSWER_BYTES = 8 * MEGABYTE;

/** Elements whose content is not text to read. */
const HIDDEN = new Set(["script", "style", "noscript", "svg", "title"]);
const BREAKS = new Set(["br", "/p", "/li", "/div", "/h1", "/h2", "/h3", "/h4", "/h5", "/h6", "/tr"]);
const LD_JSON = /\btype\s*=\s*["']?application\/ld\+json\b/i;

interface Piece {
  readonly kind: "text" | "ld-json";
  readonly text: string;
}

/**
 * The page cut into visible text and structured data, in one pass from left to right. Every search starts where the last one
 * ended and a closing tag that is missing is looked for only once, so the time grows with the length of the page: patterns
 * with a lazy «anything» took minutes on a page made of tags that never close.
 */
function* piecesOf(html: string): Generator<Piece> {
  // Letters A-Z only: `toLowerCase` can change the length of a text, and the positions must be those of `html`.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const missing = new Set<string>();
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    const close = open < 0 ? -1 : html.indexOf(">", open);
    if (close < 0) {
      yield { kind: "text", text: html.slice(at) };
      return;
    }
    if (open > at) yield { kind: "text", text: html.slice(at, open) };
    const tag = lower.slice(open + 1, close);
    const name = /^\/?[a-z][a-z0-9]*/.exec(tag)?.[0] ?? "";
    at = close + 1;
    yield { kind: "text", text: BREAKS.has(name) ? "\n" : " " };
    if (!HIDDEN.has(name) || missing.has(name)) continue;
    const isData = name === "script" && LD_JSON.test(tag);
    const end = lower.indexOf(`</${name}`, at);
    if (end < 0) {
      missing.add(name);
      continue;
    }
    if (isData) yield { kind: "ld-json", text: html.slice(at, end) };
    at = end;
  }
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);
const isRecipeType = (v: unknown): boolean => (Array.isArray(v) ? v.some(isRecipeType) : typeof v === "string" && v.toLowerCase().endsWith("recipe"));

/** The first object of type Recipe in a JSON-LD value: alone, in a list, or inside `@graph`. */
function findRecipe(value: unknown, depth = 0): Readonly<Record<string, unknown>> | null {
  if (depth > 4) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRecipe(item, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  if (isRecipeType(value["@type"])) return value;
  return findRecipe(value["@graph"], depth + 1);
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Text pieces as a person would read them: entities decoded, spaces collapsed, one line break at a time. */
function tidy(text: string): string {
  return text
    .replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{1,10});/gi, (m, e: string) => {
      if (e.startsWith("#")) {
        const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

export type PageRecipe = Readonly<{
  /** `schema`: the page carries a structured schema.org Recipe; `text`: only the visible text, cut at the limit. */
  kind: "schema" | "text";
  text: string;
}>;

const SCHEMA_KEYS = ["name", "recipeYield", "totalTime", "cookTime", "prepTime", "recipeIngredient", "recipeInstructions", "description"] as const;

/** The recipe of a page: its schema.org data when it has them (exact and short), otherwise its visible text. `null` when there is nothing to read. */
export function recipeFromHtml(html: string): PageRecipe | null {
  const source = html.length > MAX_HTML ? html.slice(0, MAX_HTML) : html;
  const visible: string[] = [];
  for (const piece of piecesOf(source)) {
    if (piece.kind === "text") {
      visible.push(piece.text);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(piece.text.trim());
    } catch {
      continue;
    }
    const recipe = findRecipe(parsed);
    if (recipe !== null) {
      const slim = Object.fromEntries(SCHEMA_KEYS.filter((k) => recipe[k] !== undefined).map((k) => [k, recipe[k]]));
      return { kind: "schema", text: JSON.stringify(slim).slice(0, MAX_SOURCE_CHARS) };
    }
  }
  const text = tidy(visible.join(""));
  return text.length < 80 ? null : { kind: "text", text: text.slice(0, MAX_SOURCE_CHARS) };
}

/** Fetches the page of a recipe link and reads it. A refusal of the browser (or of the policy) is `blocked`. */
export async function fetchRecipePage(fetcher: typeof fetch, link: string, signal?: AbortSignal): Promise<Result<PageRecipe & { readonly host: string }, LinkProblem>> {
  const source = recipeSourceFromUrl(link);
  if (!source.ok) return err(source.error);
  let html: string;
  try {
    const response = await fetcher(source.value.url, { signal: signal ?? null, credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow" });
    if (!response.ok) return err("not-ok");
    const text = await readTextUpTo(response, MAX_ANSWER_BYTES);
    if (text === null) return err("no-recipe");
    html = text;
  } catch {
    return err(signal?.aborted === true ? "aborted" : "blocked");
  }
  const found = recipeFromHtml(html);
  return found === null ? err("no-recipe") : ok({ ...found, host: source.value.host });
}
