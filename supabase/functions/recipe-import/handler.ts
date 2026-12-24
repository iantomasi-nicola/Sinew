import { ReplySchema, RequestSchema, type ErrorCode } from "../_shared/contract.ts";
import { recipeFromHtml } from "../_shared/extract.ts";
import { fetchPage, type FetchProblem, type SafeFetchDeps, type SafeFetchLimits } from "../_shared/safe-fetch.ts";

/*
  `recipe-import` (SNW-169): reads the recipe of a web page on the server, because the browser cannot (CORS, and the app's
  content security policy only allows its own hosts). The request needs a signed-in user and is limited per user.
  Every dependency (who is calling, the quota, the network, the DNS) is injected: index.ts wires the real ones, tests wire fakes.
*/

export interface HandlerDeps extends SafeFetchDeps {
  /** The id of the user the bearer token belongs to, or `null` when it is not a signed-in user (anon key, expired, forged). */
  readonly authenticate: (token: string) => Promise<string | null>;
  /** Spends one unit of the user's quota with the caller's own token: `true` allowed, `false` limit reached, `"error"` the check itself failed. */
  readonly consumeQuota: (token: string) => Promise<boolean | "error">;
  readonly limits?: SafeFetchLimits;
  /** The origin allowed to read the reply from a browser; `*` is enough because the call carries a bearer token, not a cookie. */
  readonly allowOrigin?: string;
}

const STATUS: Readonly<Record<ErrorCode, number>> = {
  unauthorized: 401,
  "bad-request": 400,
  "method-not-allowed": 405,
  "rate-limited": 429,
  "invalid-url": 400,
  "unsupported-scheme": 400,
  credentials: 400,
  "forbidden-host": 400,
  "unsupported-port": 400,
  "dns-failed": 502,
  "too-many-redirects": 502,
  "redirect-invalid": 502,
  "not-ok": 502,
  "unsupported-content": 415,
  timeout: 504,
  network: 502,
  "no-recipe": 422,
  unavailable: 503,
};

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
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) return fail("bad-request");

    // The quota is spent before anything is downloaded, so a flood costs the server one database call per request, not one page.
    let quota: boolean | "error";
    try {
      quota = await deps.consumeQuota(token);
    } catch {
      quota = "error";
    }
    if (quota === "error") return fail("unavailable");
    if (!quota) return fail("rate-limited");

    const page = await fetchPage(parsed.data.url, deps, deps.limits);
    if (!page.ok) return fail(page.problem satisfies FetchProblem);
    const recipe = recipeFromHtml(page.html);
    if (recipe === null) return fail("no-recipe");
    // The reply is checked against its own schema before it leaves: what goes out is what the contract says.
    const reply = ReplySchema.safeParse({ ...recipe, host: page.finalUrl.hostname.toLowerCase().replace(/\.$/, "") });
    return reply.success ? respond(200, reply.data, allowOrigin) : fail("no-recipe");
  };
}
