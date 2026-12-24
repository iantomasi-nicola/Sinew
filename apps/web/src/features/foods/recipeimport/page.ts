import { err, ok, recipeSourceFromUrl, type RecipeUrlError, type Result } from "@sinew/domain";
import { z } from "zod";
import type { FunctionsClient } from "../../../sync/functions";

/*
  Reading a recipe page. The browser cannot do it (most sites refuse cross-origin reads, and the content security policy only
  lets Sinew talk to its own hosts), so a Supabase Edge Function, `recipe-import`, downloads the page on the server and
  returns the recipe it finds. It needs the signed-in account; what it says goes through a schema before anything uses it.
  What the page says is DATA; nothing here runs a script or follows an instruction. The contract is
  supabase/functions/_shared/contract.ts.
*/

export const RECIPE_IMPORT_FUNCTION = "recipe-import";

export type PageProblem =
  | "local-only"
  | "signed-out"
  | "rate-limited"
  | "forbidden-host"
  | "dns-failed"
  | "redirect"
  | "not-ok"
  | "unsupported-content"
  | "timeout"
  | "network"
  | "no-recipe"
  | "unavailable"
  | "aborted";
export type LinkProblem = RecipeUrlError | PageProblem;

export type PageRecipe = Readonly<{
  /** `schema`: the page carries a structured schema.org Recipe; `text`: only the visible text, cut at the limit. */
  kind: "schema" | "text";
  text: string;
}>;

const ReplySchema = z.object({ kind: z.enum(["schema", "text"]), text: z.string().min(1).max(12_000), host: z.string().min(1).max(253) });
const ErrorSchema = z.object({ error: z.string() });

/** What the server says (its `error` code) in the words of the screen. A code this app does not know is `unavailable`. */
const SERVER_CODES: Readonly<Record<string, LinkProblem>> = {
  unauthorized: "signed-out",
  "rate-limited": "rate-limited",
  "invalid-url": "not-a-url",
  "unsupported-scheme": "unsupported-scheme",
  credentials: "credentials",
  "unsupported-port": "unsupported-port",
  "forbidden-host": "forbidden-host",
  "dns-failed": "dns-failed",
  "too-many-redirects": "redirect",
  "redirect-invalid": "redirect",
  "not-ok": "not-ok",
  "unsupported-content": "unsupported-content",
  timeout: "timeout",
  network: "not-ok",
  "no-recipe": "no-recipe",
};

/** The error code in the body of an error answer of the function, or `null` when the request got no answer (offline, blocked). */
async function serverCode(context: unknown): Promise<string | null> {
  if (typeof context !== "object" || context === null || !("json" in context) || typeof context.json !== "function") return null;
  try {
    const parsed = ErrorSchema.safeParse(await (context as { json(): Promise<unknown> }).json());
    return parsed.success ? parsed.data.error : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Asks the server to read the page of a recipe link. `functions` is the signed-in account's; the caller says «signed out» or «local only» without calling. */
export async function fetchRecipePage(functions: FunctionsClient, link: string, signal?: AbortSignal): Promise<Result<PageRecipe & { readonly host: string }, LinkProblem>> {
  const source = recipeSourceFromUrl(link);
  if (!source.ok) return err(source.error);
  let answer: Awaited<ReturnType<FunctionsClient["invoke"]>>;
  try {
    answer = await functions.invoke(RECIPE_IMPORT_FUNCTION, { body: { url: source.value.url }, ...(signal === undefined ? {} : { signal }) });
  } catch {
    return err(signal?.aborted === true ? "aborted" : "network");
  }
  if (answer.error !== null) {
    if (signal?.aborted === true) return err("aborted");
    const code = await serverCode(answer.error.context);
    return err(code === null ? "network" : (SERVER_CODES[code] ?? "unavailable"));
  }
  const reply = ReplySchema.safeParse(answer.data);
  return reply.success ? ok(reply.data) : err("unavailable");
}
