/*
  What a recipe page says, as data: its schema.org Recipe when it has one (exact and short), otherwise its visible text.
  Nothing here runs a script or follows an instruction found in the page. The same limits as the app's reading of text
  (`MAX_SOURCE_CHARS` in the app: the AI request cuts at the same number).
*/

export const MAX_TEXT_CHARS = 12_000;

/** The most of a page that is looked at. */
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

export interface PageRecipe {
  /** `schema`: the page carries a structured schema.org Recipe; `text`: only the visible text, cut at the limit. */
  readonly kind: "schema" | "text";
  readonly text: string;
}

const SCHEMA_KEYS = ["name", "recipeYield", "totalTime", "cookTime", "prepTime", "recipeIngredient", "recipeInstructions", "description"] as const;

/** The recipe of a page, or `null` when there is nothing to read. */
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
      return { kind: "schema", text: JSON.stringify(slim).slice(0, MAX_TEXT_CHARS) };
    }
  }
  const text = textOf(source);
  return text.length < 80 ? null : { kind: "text", text: text.slice(0, MAX_TEXT_CHARS) };
}
