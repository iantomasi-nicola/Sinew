import { z } from "zod";

/*
  The wire contract of `recipe-import`, as the function enforces it. The app has its own copy of the reply schema
  (apps/web/src/features/foods/recipeimport/page.ts): data from the network is validated where it enters.
*/

export const RequestSchema = z.strictObject({ url: z.string().min(1).max(2_048) });

export const ReplySchema = z.strictObject({
  kind: z.enum(["schema", "text"]),
  text: z.string().min(1).max(12_000),
  host: z.string().min(1).max(253),
});
export type Reply = z.infer<typeof ReplySchema>;

export const ERROR_CODES = [
  "unauthorized",
  "bad-request",
  "method-not-allowed",
  "rate-limited",
  "invalid-url",
  "unsupported-scheme",
  "credentials",
  "forbidden-host",
  "unsupported-port",
  "dns-failed",
  "too-many-redirects",
  "redirect-invalid",
  "not-ok",
  "unsupported-content",
  "timeout",
  "network",
  "no-recipe",
  "unavailable",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ErrorReplySchema = z.strictObject({ error: z.enum(ERROR_CODES) });
