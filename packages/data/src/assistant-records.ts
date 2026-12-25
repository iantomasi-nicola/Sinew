import { z } from "zod";
import { ASSISTANT_CATEGORIES, err, ok, PROVENANCE, readAssistantText, type AssistantContext, type AssistantSegment, type AssistantTextError, type Result } from "@sinew/domain";
import { findJsonObjects } from "./ai-records";
import { IdSchema, parseWith } from "./domain-records";
import type { CollectionSchemas } from "./record";

/**
 * The assistant's side of the data layer: the answer of the model read as untrusted DATA, and the record of one exchange (a question, the
 * exact text that left the device, what came back). The exchanges are a LOCAL-ONLY collection: never in the outbox, never sent to the cloud,
 * in a backup only when the person asks for it (`BackupOptions.includeLocal`).
 */
export const ASSISTANT_COLLECTION = "assistant_exchanges";

/** The screens a proposal may point to. A closed list: a model can never send the person to an address of its own. */
export const ASSISTANT_SCREENS = ["meals", "checkin", "journal", "wellbeing", "soreness", "recap", "insights", "training", "energy"] as const;
export type AssistantScreen = (typeof ASSISTANT_SCREENS)[number];

export const ASSISTANT_QUESTION_KINDS = ["week", "month", "screen", "free"] as const;
export type AssistantQuestionKind = (typeof ASSISTANT_QUESTION_KINDS)[number];

const MAX_PARAGRAPHS = 8;
const MAX_PARAGRAPH = 1200;
const MAX_PROPOSALS = 3;
/** What is kept of an answer that was put aside. */
const MAX_RAW = 4000;

// ---------------------------------------------------------------- the answer

const AnswerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("answer"),
    paragraphs: z.array(z.string().trim().min(1).max(MAX_PARAGRAPH)).min(1).max(MAX_PARAGRAPHS),
    proposals: z.array(z.object({ screen: z.enum(ASSISTANT_SCREENS), text: z.string().trim().min(1).max(MAX_PARAGRAPH) })).max(MAX_PROPOSALS).nullish().transform((v) => v ?? []),
  }),
  // The app says these two with its own words: whatever text comes along is not shown.
  z.object({ kind: z.literal("no-data") }),
  z.object({ kind: z.literal("medical") }),
]);

export interface AssistantProposal {
  readonly screen: AssistantScreen;
  readonly text: readonly AssistantSegment[];
}

export type AssistantAnswer =
  | { readonly status: "answered"; readonly paragraphs: readonly (readonly AssistantSegment[])[]; readonly proposals: readonly AssistantProposal[] }
  | { readonly status: "no-data" }
  | { readonly status: "medical" };

/** Why an answer was put aside whole instead of shown. */
export const ASSISTANT_REFUSALS = ["empty", "unreadable", "wrong-shape", "unsourced-number", "unknown-reference"] as const satisfies readonly ("empty" | "unreadable" | "wrong-shape" | AssistantTextError)[];
export type AssistantRefusal = (typeof ASSISTANT_REFUSALS)[number];

/** Reads the model's text against the context it was given. One bad figure refuses the whole answer: a text with a hole in it could mean the opposite. */
export function parseAssistantAnswer(text: string, context: Pick<AssistantContext, "facts" | "literals">): Result<AssistantAnswer, AssistantRefusal> {
  const objects = findJsonObjects(text);
  if (!objects.ok) return err(objects.error.kind === "empty" ? "empty" : "unreadable");
  const shaped = objects.value.map((o) => AnswerSchema.safeParse(o)).find((r) => r.success);
  if (shaped?.data === undefined) return err("wrong-shape");
  const answer = shaped.data;
  if (answer.kind !== "answer") return ok({ status: answer.kind });
  const refs = new Set(context.facts.map((f) => f.ref));
  const paragraphs: (readonly AssistantSegment[])[] = [];
  for (const paragraph of answer.paragraphs) {
    const read = readAssistantText(paragraph, refs, context.literals);
    if (!read.ok) return read;
    paragraphs.push(read.value);
  }
  const proposals: AssistantProposal[] = [];
  for (const proposal of answer.proposals) {
    const read = readAssistantText(proposal.text, refs, context.literals);
    if (!read.ok) return read;
    proposals.push({ screen: proposal.screen, text: read.value });
  }
  return ok({ status: "answered", paragraphs, proposals });
}

// ---------------------------------------------------------------- the record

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
