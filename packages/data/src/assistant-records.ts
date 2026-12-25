import { z } from "zod";
import { ASSISTANT_COLLECTION } from "./local-names";
import { ASSISTANT_CATEGORIES, PROVENANCE, type AssistantTextError, type Result } from "@sinew/domain";
import { IdSchema, parseWith } from "./domain-records";
import type { CollectionSchemas } from "./record";

/**
 * The record of one exchange with the assistant: a question, the exact text that left the device, what came back (assistant-answer.ts reads it). The exchanges are a LOCAL-ONLY collection: never in the outbox, never sent to the cloud,
 * in a backup only when the person asks for it (`BackupOptions.includeLocal`).
 */
export { ASSISTANT_COLLECTION };

/** The screens a proposal may point to. A closed list: a model can never send the person to an address of its own. */
export const ASSISTANT_SCREENS = ["meals", "checkin", "journal", "wellbeing", "soreness", "recap", "insights", "training", "energy"] as const;
export type AssistantScreen = (typeof ASSISTANT_SCREENS)[number];

export const ASSISTANT_QUESTION_KINDS = ["week", "month", "screen", "free"] as const;
export type AssistantQuestionKind = (typeof ASSISTANT_QUESTION_KINDS)[number];

/** What is kept of an answer that was put aside. */
const MAX_RAW = 4000;

/** Why an answer was put aside whole instead of shown. */
export const ASSISTANT_REFUSALS = ["empty", "unreadable", "wrong-shape", "unsourced-number", "unknown-reference"] as const satisfies readonly ("empty" | "unreadable" | "wrong-shape" | AssistantTextError)[];
export type AssistantRefusal = (typeof ASSISTANT_REFUSALS)[number];

const SegmentSchema = z.union([z.object({ ref: z.string().regex(/^N\d+$/) }), z.object({ text: z.string() })]);
const TextSchema = z.array(SegmentSchema);
const FactSchema = z.object({ ref: z.string().regex(/^N\d+$/), category: z.enum(ASSISTANT_CATEGORIES), label: z.string(), shown: z.string(), basis: z.string(), provenance: z.enum(PROVENANCE) });

const ResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("answered"), paragraphs: z.array(TextSchema).min(1), proposals: z.array(z.object({ screen: z.enum(ASSISTANT_SCREENS), text: TextSchema })) }),
  z.object({ status: z.literal("no-data") }),
  z.object({ status: z.literal("medical") }),
  /** An answer put aside: why, and the start of its text, never shown as an answer. */
  z.object({ status: z.literal("refused"), reason: z.enum(ASSISTANT_REFUSALS), raw: z.string().max(MAX_RAW) }),
]);

export const AssistantExchangeSchema = z
  .object({
    id: IdSchema,
    askedAtMs: z.number().int().nonnegative(),
    kind: z.enum(ASSISTANT_QUESTION_KINDS),
    question: z.string().min(1),
    period: z.string().nullable(),
    /** The name of the screen asked about, `null` for a question about the data. */
    screen: z.string().nullable(),
    /** The exact text that left the device. */
    sent: z.string().min(1),
    model: z.string(),
    /** What the provider counted for this request, `null` when it did not say. */
    tokens: z.number().int().nonnegative().nullable(),
    facts: z.array(FactSchema),
    result: ResultSchema,
  })
  // Every figure an answer names must be in the record: an exchange can never show a hole where a number was.
  .refine((e) => {
    const refs = new Set(e.facts.map((f) => f.ref));
    const texts = e.result.status === "answered" ? [...e.result.paragraphs, ...e.result.proposals.map((p) => p.text)] : [];
    return texts.flat().every((s) => !("ref" in s) || refs.has(s.ref));
  }, "an answer names a figure the exchange does not hold");
export type AssistantExchange = z.infer<typeof AssistantExchangeSchema>;

export const refusedResult = (reason: AssistantRefusal, raw: string): AssistantExchange["result"] => ({ status: "refused", reason, raw: raw.slice(0, MAX_RAW) });

export const assistantExchangeFromData = (data: unknown): Result<AssistantExchange, string> => parseWith(AssistantExchangeSchema, data);

export const ASSISTANT_COLLECTION_SCHEMAS: CollectionSchemas = { [ASSISTANT_COLLECTION]: AssistantExchangeSchema };
