import { err, ok, recipeSourceFromUrl, type RecipeUrlError, type Result } from "@sinew/domain";
import { MAX_SOURCE_CHARS } from "./prompt";

/*
  Reading a recipe page from the browser. Only what the browser itself may reach: many sites refuse (CORS) and the content
  security policy of Sinew lists the hosts it talks to, so a refusal is the usual case and it is told, never hidden: the
  person pastes the text instead. What the page says is DATA; nothing here runs a script or follows an instruction.
*/

export type PageProblem = "blocked" | "not-ok" | "no-recipe" | "aborted";
export type LinkProblem = RecipeUrlError | PageProblem;

/** The most of a page that is read: a recipe page is a few hundred kilobytes at most. */
const MAX_HTML = 2_000_000;

const LD_JSON = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;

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

/** The visible text of a page, roughly: scripts, styles and tags out, entities decoded, spaces collapsed. */
function textOf(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/li|\/div|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e.startsWith("#")) {
        const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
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
  for (const match of source.matchAll(LD_JSON)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse((match[1] ?? "").trim());
    } catch {
      continue;
    }
    const recipe = findRecipe(parsed);
    if (recipe !== null) {
      const slim = Object.fromEntries(SCHEMA_KEYS.filter((k) => recipe[k] !== undefined).map((k) => [k, recipe[k]]));
      return { kind: "schema", text: JSON.stringify(slim).slice(0, MAX_SOURCE_CHARS) };
    }
  }
  const text = textOf(source);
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
    html = await response.text();
  } catch {
    return err(signal?.aborted === true ? "aborted" : "blocked");
  }
  const found = recipeFromHtml(html);
  return found === null ? err("no-recipe") : ok({ ...found, host: source.value.host });
}
