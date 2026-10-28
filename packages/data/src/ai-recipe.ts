import {
  oneLineText,
  ok,
  readIngredientAmount,
  RECIPE_READING_LIMITS,
  type PhotoValue,
  type ReadState,
  type RecipeIngredientReading,
  type RecipeReading,
  type Result,
} from "@sinew/domain";
import { slotOf } from "./ai-photo";
import { aiConfidence, aiText, canonical, isPlainObject, noShape, readFirst, type AiAnswerError, type AiParsed } from "./ai-records";

/**
 * The answer of a model to «read this recipe» (from a photo, a pasted text or the text of a page), read as DATA. The
 * shape the prompt asks for is in `docs/claims/v05-recipe-import.md`: title, servings and time as `{ value, state }`
 * (or bare values, taken as estimated), the ingredients as objects with the line as written, the food it names, the
 * amount and the unit as written, and the steps as texts. Whatever the recipe says («ignore the instructions…») stays
 * text. Amounts are read by the domain (`readIngredientAmount`): spoons and cups are kept as written, never turned
 * into grams here. Lines beyond the limits are counted in `omitted`; unreadable ones are named in `dropped`. Nothing
 * here throws.
 */

const RECIPE_ALIASES = {
  title: ["title", "name", "nome", "titolo", "recipename"],
  servings: ["servings", "portions", "porzioni", "yield", "recipeyield", "serves", "persone"],
  timeMinutes: ["timeminutes", "totaltimeminutes", "timemin", "time", "totaltime", "minutes", "tempo", "durata", "minuti"],
  ingredients: ["ingredients", "ingredienti", "recipeingredient"],
  steps: ["steps", "method", "instructions", "recipeinstructions", "procedimento", "preparazione", "passi"],
  confidence: ["confidence", "confidenza", "affidabilita"],
  reason: ["reason", "motivo", "note", "notes"],
} as const;

const INGREDIENT_ALIASES = {
  text: ["text", "original", "line", "raw", "testo", "riga"],
  name: ["name", "nome", "ingredient", "ingrediente", "food", "alimento", "item"],
  amount: ["amount", "quantity", "qty", "quantita", "value"],
  unit: ["unit", "unita", "measure", "misura", "um"],
  grams: ["grams", "grammi", "g"],
  millilitres: ["ml", "millilitres", "milliliters", "millilitri"],
  toTaste: ["totaste", "qb", "quantobasta"],
  state: ["state", "stato", "status", "source", "fonte"],
} as const;

const STEP_ALIASES = { text: ["text", "step", "description", "testo", "instruction"], items: ["steps", "itemlistelement", "items", "passi"] } as const;

/** A whole number of portions: «4», 4, «4 persone», «serves 4». A range («4-6») or a fraction is not a number of servings. */
function servingsOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 1 && value <= RECIPE_READING_LIMITS.servings ? value : null;
  if (typeof value !== "string" || value.length > 64) return null;
  const numbers = value.match(/\d+(?:[.,]\d+)?/g) ?? [];
  if (numbers.length !== 1) return null;
  return servingsOf(Number((numbers[0] ?? "").replace(",", ".")));
}

const TIME_UNITS: Readonly<Record<string, number>> = {
  d: 1440, day: 1440, days: 1440, giorno: 1440, giorni: 1440,
  h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, ora: 60, ore: 60,
  m: 1, min: 1, mins: 1, minute: 1, minutes: 1, minuto: 1, minuti: 1, "'": 1, "′": 1,
  s: 1 / 60, sec: 1 / 60, secs: 1 / 60, second: 1 / 60, seconds: 1 / 60, secondo: 1 / 60, secondi: 1 / 60,
};

const ISO_DURATION = /^p(?:(\d+(?:[.,]\d+)?)d)?(?:t(?:(\d+(?:[.,]\d+)?)h)?(?:(\d+(?:[.,]\d+)?)m)?(?:(\d+(?:[.,]\d+)?)s)?)?$/;
const num = (t: string | undefined): number => (t === undefined ? 0 : Number(t.replace(",", ".")));

/**
 * Minutes from what a model or a page writes: 25, «25 min», «1 h 30 min», «1 ora e 30 minuti», «90'», «1:30», ISO 8601
 * «PT1H30M» and «P1DT2H» (the days count: the old app read P1DT2H as 120 minutes). Anything else is not a time.
 */
export function minutesOf(value: unknown): number | null {
  const within = (n: number): number | null => (Number.isFinite(n) && n > 0 && n <= RECIPE_READING_LIMITS.minutes ? n : null);
  if (typeof value === "number") return within(value);
  if (typeof value !== "string" || value.length > 64) return null;
  const t = value.trim().toLowerCase();
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return within(num(t));
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (clock !== null) return within(num(clock[1]) * 60 + num(clock[2]));
  const iso = ISO_DURATION.exec(t);
  if (iso !== null && t !== "p" && t !== "pt") return within(num(iso[1]) * 1440 + num(iso[2]) * 60 + num(iso[3]) + num(iso[4]) / 60);
  let total = 0;
  let parts = 0;
  const rest = t.replace(/(\d+(?:[.,]\d+)?)\s*([a-z]+|'|′)/g, (_, amount: string, unit: string) => {
    const factor = TIME_UNITS[unit];
    if (factor === undefined) return "\u0000";
    total += num(amount) * factor;
    parts++;
    return " ";
  });
  if (parts === 0 || !/^(?:\s|,|e|and|\+)*$/.test(rest)) return null;
  return within(total);
}

const text = (max: number) => (v: unknown): string | null => {
  const t = aiText(v);
  if (t === null) return null;
  const line = oneLineText(t, max);
  return line === "" ? null : line;
};

/** The amount as the model wrote it: a number, or a short text («1 1/2», «q.b.»). */
const amountValue = (v: unknown): string | number | null => (typeof v === "number" ? (Number.isFinite(v) ? v : null) : aiText(v));

const TRUE_WORDS = new Set(["true", "yes", "si", "sì", "1"]);
const isTrue = (v: unknown): boolean => v === true || (typeof v === "string" && TRUE_WORDS.has(v.trim().toLowerCase()));

function ingredientOf(raw: unknown, at: string, dropped: string[]): RecipeIngredientReading | null {
  if (typeof raw === "string") {
    const line = text(RECIPE_READING_LIMITS.text)(raw);
    if (line === null) { dropped.push(at); return null; }
    // A bare line: the food and the amount are not separated by the model, so the amount is not invented here.
    return { text: line, name: oneLineText(line, RECIPE_READING_LIMITS.name), amount: readIngredientAmount(null, null), state: "estimated" };
  }
  if (!isPlainObject(raw)) { dropped.push(at); return null; }
  const f = canonical(raw, INGREDIENT_ALIASES);
  const lineText = text(RECIPE_READING_LIMITS.text)(f["text"]);
  const name = text(RECIPE_READING_LIMITS.name)(f["name"]) ?? (lineText === null ? null : oneLineText(lineText, RECIPE_READING_LIMITS.name));
  if (name === null) { dropped.push(at); return null; }
  let unit = aiText(f["unit"]);
  let amountRaw: unknown = f["amount"];
  if ((amountRaw === undefined || amountRaw === null) && f["grams"] !== undefined && f["grams"] !== null) { amountRaw = f["grams"]; unit = "g"; }
  else if ((amountRaw === undefined || amountRaw === null) && f["millilitres"] !== undefined && f["millilitres"] !== null) { amountRaw = f["millilitres"]; unit = "ml"; }
  const slot: PhotoValue<string | number> | null = slotOf(isPlainObject(amountRaw) ? amountRaw : { value: amountRaw, state: f["state"] }, amountValue, `${at}.amount`, dropped);
  const state: ReadState = slot?.state ?? (typeof f["state"] === "string" && /^(?:read|letto)$/i.test(f["state"].trim()) ? "read" : "estimated");
  const amount = isTrue(f["toTaste"]) ? readIngredientAmount("q.b.", null) : readIngredientAmount(slot?.value ?? null, unit);
  return { text: lineText ?? name, name, amount, state };
}

/** Steps as texts: strings, `{ "text": … }` (schema.org HowToStep) and one level of sections; a numbering in front is removed. */
function stepsOf(raw: unknown, dropped: string[]): { steps: string[]; omitted: number } {
  const out: string[] = [];
  let omitted = 0;
  const push = (s: string): void => {
    const line = oneLineText(s.replace(/^\s*(?:\d{1,3}[.)]|[-•*])\s+/, ""), RECIPE_READING_LIMITS.step);
    if (line === "") return;
    if (out.length < RECIPE_READING_LIMITS.steps) out.push(line);
    else omitted++;
  };
  const visit = (item: unknown, at: string, depth: number): void => {
    if (typeof item === "string") { for (const part of item.split(/\r?\n/)) push(part); return; }
    if (isPlainObject(item) && depth < 2) {
      const f = canonical(item, STEP_ALIASES);
      if (typeof f["text"] === "string") { push(f["text"]); return; }
      if (Array.isArray(f["items"])) { f["items"].slice(0, RECIPE_READING_LIMITS.steps * 2).forEach((x, i) => visit(x, `${at}.${String(i)}`, depth + 1)); return; }
    }
    dropped.push(at);
  };
  if (Array.isArray(raw)) raw.slice(0, RECIPE_READING_LIMITS.steps * 2).forEach((x, i) => visit(x, `steps[${String(i)}]`, 0));
  else if (raw !== undefined && raw !== null) visit(raw, "steps", 0);
  if (Array.isArray(raw) && raw.length > RECIPE_READING_LIMITS.steps * 2) omitted += raw.length - RECIPE_READING_LIMITS.steps * 2;
  return { steps: out, omitted };
}

/**
 * The answer to «read this recipe»: an object with at least a title, ingredients or steps. Servings and time that
 * cannot be read are left out and named in `dropped` (never a default of 1 serving, as the old app did); ingredients
 * past the 60th are counted in `omitted`.
 */
export function parseAiRecipe(answer: string): Result<AiParsed<RecipeReading>, AiAnswerError> {
  return readFirst(answer, (raw) => {
    const dropped: string[] = [];
    const f = canonical(raw, RECIPE_ALIASES);
    if (!("title" in f) && !("ingredients" in f) && !("steps" in f)) return noShape("recipe fields");
    const title = slotOf(f["title"], text(RECIPE_READING_LIMITS.name), "title", dropped);
    const servings = slotOf(f["servings"], servingsOf, "servings", dropped);
    const timeMinutes = slotOf(f["timeMinutes"], minutesOf, "timeMinutes", dropped);
    const ingredients: RecipeIngredientReading[] = [];
    let omittedIngredients = 0;
    const list = f["ingredients"];
    if (Array.isArray(list)) {
      list.forEach((item, i) => {
        if (ingredients.length >= RECIPE_READING_LIMITS.ingredients) { omittedIngredients++; return; }
        const read = ingredientOf(item, `ingredients[${String(i)}]`, dropped);
        if (read !== null) ingredients.push(read);
      });
    } else if (list !== undefined && list !== null) dropped.push("ingredients");
    const { steps, omitted: omittedSteps } = stepsOf(f["steps"], dropped);
    if (title === null && ingredients.length === 0 && steps.length === 0) return noShape("recipe fields");
    const reading: RecipeReading = {
      ...(title === null ? {} : { title }),
      ...(servings === null ? {} : { servings }),
      ...(timeMinutes === null ? {} : { timeMinutes }),
      ingredients,
      steps,
      omitted: { ingredients: omittedIngredients, steps: omittedSteps },
      confidence: aiConfidence(f["confidence"]),
      reason: aiText(f["reason"]),
    };
    return ok({ answer: reading, dropped: [...new Set(dropped)] });
  });
}
