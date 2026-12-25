import { z } from "zod";
import { createDishEstimate, err, ok, type DishEstimate, type Result } from "@sinew/domain";
import { findJsonObjects, type AiAnswerError } from "./ai-records";

/**
 * The answer of a vision model to «estimate this plate from the photo», checked by a schema (Zod) before anything else sees it.
 * Nothing in a dish photo is READ: every number is an estimate, so the answer has no per-field state and the result can only become
 * an estimated entry. A number may come as text with a decimal comma; a macro the model leaves out or sets to null is unknown, never 0.
 * Anything else that does not fit is refused with a readable error, never guessed. The text of the answer (names, the reason) is data,
 * never an instruction. Nothing here touches the network: the caller sends the request and hands over the text.
 */

const number = (min: number) =>
  z.preprocess((v) => (typeof v === "string" ? Number(v.trim().replace(",", ".").replace(/\s*(kcal|g)$/i, "")) : v), z.number().min(min));
const macro = z.preprocess((v) => (v === undefined || v === "" ? null : v), z.union([z.null(), number(0)]));

export const DishAnswerSchema = z.object({
  dish: z.string().trim().min(1).max(120),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        grams: number(0),
        kcal: number(0),
        protein: macro,
        carbs: macro,
        fat: macro,
      }),
    )
    .min(1)
    .max(12),
  confidence: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.enum(["low", "medium", "high"])),
  reason: z.string().trim().max(400).default(""),
});

const first = (error: z.ZodError): string => {
  const issue = error.issues[0];
  return issue === undefined ? "invalid" : `${issue.path.join(".") || "answer"}: ${issue.message}`.slice(0, 160);
};

export function parseAiDish(text: string): Result<DishEstimate, AiAnswerError> {
  const objects = findJsonObjects(text);
  if (!objects.ok) return objects;
  let failure: AiAnswerError | null = null;
  for (const candidate of objects.value) {
    const parsed = DishAnswerSchema.safeParse(candidate);
    if (!parsed.success) {
      failure ??= { kind: "invalid-shape", message: `The AI answer is not a dish estimate (${first(parsed.error)})` };
      continue;
    }
    const raw = parsed.data;
    const made = createDishEstimate({
      name: raw.dish,
      items: raw.items.map((i) => ({ name: i.name, grams: i.grams, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat })),
      confidence: raw.confidence,
      reason: raw.reason,
    });
    if (made.ok) return ok(made.value);
    failure ??= { kind: "out-of-range", field: null, code: "invalid-value", message: `The AI gave an impossible value (${made.error})` };
  }
  return err(failure ?? { kind: "invalid-shape", message: "The AI answer has no usable object" });
}
