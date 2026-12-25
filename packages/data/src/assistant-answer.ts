import { z } from "zod";
import { err, ok, readAssistantText, type AssistantContext, type AssistantSegment, type Result } from "@sinew/domain";
import { findJsonObjects } from "./ai-records";
import { ASSISTANT_SCREENS, type AssistantRefusal, type AssistantScreen } from "./assistant-records";

/*
  The answer of the assistant's model, read as untrusted DATA. Apart from the record it becomes: every start of the app needs the schema of the
  record, only the assistant needs this.
*/

const MAX_PARAGRAPHS = 8;
const MAX_PARAGRAPH = 1200;
const MAX_PROPOSALS = 3;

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
