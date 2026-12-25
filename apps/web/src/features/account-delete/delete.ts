import { err, ok, type Result } from "@sinew/domain";
import { z } from "zod";
import type { FunctionsClient } from "../../sync/functions";

/*
  Deleting the account in one step. The Edge Function `delete-account` empties the account's photo folder through the
  Storage API and then deletes the user, whose records go with it (supabase/functions/delete-account). The app only sends
  the confirmation word the function requires; the person's two taps (and the word they type) are asked on the screen
  before this is called. What stays on this device is not touched here.
*/

export const DELETE_ACCOUNT_FUNCTION = "delete-account";
/** The literal the function demands: a request without it is refused, so a stray call cannot delete anything. */
export const SERVER_CONFIRMATION = "delete-my-account";

export type DeleteProblem = "signed-out" | "network" | "photos-failed" | "delete-failed" | "unavailable";

const ReplySchema = z.object({ deleted: z.literal(true), photosRemoved: z.number().int().min(0) });
const ErrorSchema = z.object({ error: z.string() });

async function serverCode(context: unknown): Promise<string | null> {
  if (typeof context !== "object" || context === null || !("json" in context) || typeof context.json !== "function") return null;
  try {
    const parsed = ErrorSchema.safeParse(await (context as { json(): Promise<unknown> }).json());
    return parsed.success ? parsed.data.error : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function deleteAccount(functions: FunctionsClient): Promise<Result<{ readonly photosRemoved: number }, DeleteProblem>> {
  let answer: Awaited<ReturnType<FunctionsClient["invoke"]>>;
  try {
    answer = await functions.invoke(DELETE_ACCOUNT_FUNCTION, { body: { confirm: SERVER_CONFIRMATION } });
  } catch {
    return err("network");
  }
  if (answer.error !== null) {
    const code = await serverCode(answer.error.context);
    if (code === null) return err("network");
    return err(code === "unauthorized" ? "signed-out" : code === "photos-failed" ? "photos-failed" : code === "delete-failed" ? "delete-failed" : "unavailable");
  }
  const reply = ReplySchema.safeParse(answer.data);
  return reply.success ? ok({ photosRemoved: reply.data.photosRemoved }) : err("unavailable");
}
