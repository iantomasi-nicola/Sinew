import { z } from "zod";

/*
  `delete-account` (SNW-2002, SNW-2401): deletes the signed-in account in one step.
  Order matters: first the photos (only the Storage API removes files; SQL cannot), then the user, whose rows
  (records, history, counters) go with the account by foreign key. If the photos cannot be removed the user is
  NOT deleted; if the user cannot be deleted the photos are already gone, and the call can simply be repeated.
  The folder removed is always `<uid>/` of the account the token belongs to: nothing in the request names a path.
  Every dependency is injected: index.ts wires the real ones (service role, inside Supabase), tests wire fakes.
*/

export const CONFIRMATION = "delete-my-account";

export const RequestSchema = z.object({ confirm: z.literal(CONFIRMATION) }).strict();
export const ReplySchema = z.object({ deleted: z.literal(true), photosRemoved: z.number().int().min(0) });
export type ErrorCode = "unauthorized" | "bad-request" | "method-not-allowed" | "unavailable" | "photos-failed" | "delete-failed";
export const ErrorReplySchema = z.object({ error: z.string() });

export interface HandlerDeps {
  /** The id of the user the bearer token belongs to, or `null` when it is not a signed-in user. */
  readonly authenticate: (token: string) => Promise<string | null>;
  /** Up to `limit` object paths (full, inside the bucket) under the folder of this user; empty when the folder is empty. */
  readonly listPhotos: (userId: string, limit: number) => Promise<readonly string[]>;
  /** Removes these objects through the Storage API; resolves with how many it removed. */
  readonly removePhotos: (paths: readonly string[]) => Promise<number>;
  readonly deleteUser: (userId: string) => Promise<void>;
  readonly allowOrigin?: string;
}

const STATUS: Readonly<Record<ErrorCode, number>> = {
  unauthorized: 401,
  "bad-request": 400,
  "method-not-allowed": 405,
  unavailable: 503,
  "photos-failed": 502,
  "delete-failed": 502,
};

const PAGE = 100;
/** A hard stop: 1000 pages of 100 photos is far above the 500 MB quota of an account. */
const MAX_PAGES = 1000;

function respond(status: number, body: unknown, allowOrigin: string): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": allowOrigin,
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
      "access-control-allow-methods": "POST, OPTIONS",
      vary: "origin",
    },
  });
}

export function createHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  const allowOrigin = deps.allowOrigin ?? "*";
  const fail = (code: ErrorCode): Response => respond(STATUS[code], { error: code }, allowOrigin);

  return async (request) => {
    if (request.method === "OPTIONS") return respond(204, null, allowOrigin);
    if (request.method !== "POST") return fail("method-not-allowed");

    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (token === undefined) return fail("unauthorized");
    let userId: string | null;
    try {
      userId = await deps.authenticate(token);
    } catch {
      return fail("unavailable");
    }
    if (userId === null) return fail("unauthorized");

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail("bad-request");
    }
    if (!RequestSchema.safeParse(body).success) return fail("bad-request");

    let removed = 0;
    try {
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) return fail("photos-failed");
        const paths = await deps.listPhotos(userId, PAGE);
        if (paths.length === 0) break;
        const n = await deps.removePhotos(paths);
        // A removal that removes nothing would loop for ever: stop and keep the account.
        if (n <= 0) return fail("photos-failed");
        removed += n;
      }
    } catch {
      return fail("photos-failed");
    }
    try {
      await deps.deleteUser(userId);
    } catch {
      return fail("delete-failed");
    }
    return respond(200, { deleted: true, photosRemoved: removed } satisfies z.infer<typeof ReplySchema>, allowOrigin);
  };
}
