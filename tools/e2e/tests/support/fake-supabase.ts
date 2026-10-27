import type { BrowserContext, Route } from "@playwright/test";
import { FakeCloud } from "../../../../apps/web/src/test-support/fake-cloud";

/*
  The browser tests never reach a real Supabase project. Every request the app makes to a *.supabase.co host is
  answered here, from memory: the sign-in endpoint of the auth service and the two sync functions. The real
  supabase-js client and the real sync engine run in the page; only the network is replaced.
*/

export const ACCOUNT = { id: "22222222-2222-4222-8222-222222222222", email: "atleta@example.test", password: "correct horse battery" } as const;

const base64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

function session() {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const token = `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: ACCOUNT.id, exp: expiresAt, role: "authenticated" })}.signature`;
  const user = { id: ACCOUNT.id, aud: "authenticated", role: "authenticated", email: ACCOUNT.email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: "refresh-placeholder", user };
}

export interface FakeSupabase {
  readonly cloud: FakeCloud;
  /** While true every request fails like a lost connection (a fulfilled route would otherwise answer even when the context is offline). */
  offline: boolean;
  /** Every request URL that was answered, so a test can prove nothing else left the browser. */
  readonly answered: string[];
}

/** Answer every Supabase request of this browser context from memory. */
export async function installFakeSupabase(context: BrowserContext, cloud: FakeCloud = new FakeCloud()): Promise<FakeSupabase> {
  const answered: string[] = [];
  const fake: FakeSupabase = { cloud, offline: false, answered };

  async function answer(route: Route): Promise<void> {
    const request = route.request();
    if (fake.offline) return route.abort("internetdisconnected");
    const url = new URL(request.url());
    answered.push(`${request.method()} ${url.pathname}`);
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization, apikey, content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "content-type": "application/json",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const body = request.postData() === null ? {} : (JSON.parse(request.postData() ?? "{}") as Record<string, unknown>);

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const right = body["email"] === ACCOUNT.email && body["password"] === ACCOUNT.password;
      return right
        ? route.fulfill({ status: 200, headers, body: JSON.stringify(session()) })
        : route.fulfill({ status: 400, headers, body: JSON.stringify({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }) });
    }
    if (url.pathname === "/auth/v1/token") return route.fulfill({ status: 200, headers, body: JSON.stringify(session()) });
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers, body: "" });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, body: JSON.stringify(session().user) });
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const reply = cloud.call(url.pathname.slice("/rest/v1/rpc/".length), body);
      return route.fulfill({ status: reply.status, headers, body: JSON.stringify(reply.body) });
    }
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ message: "not faked" }) });
  }

  await context.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\//, (route) => answer(route));
  return fake;
}
