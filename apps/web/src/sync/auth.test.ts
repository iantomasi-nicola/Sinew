import * as sdk from "@supabase/supabase-js";
import { afterEach, describe, expect, it } from "vitest";
import { AUTH_STORAGE_KEY, createSupabaseGateway, parseSupabaseConfig } from "./auth";

/*
  The real supabase-js client runs here; only `fetch` is replaced, so nothing leaves the process and the key is a placeholder.
*/
const CONFIG = { url: "https://project.example.test", key: "sb_publishable_placeholder" };
const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "atleta@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const base64url = (value: unknown): string => btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (expiresAt: number): string => `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: USER.id, exp: expiresAt, role: "authenticated" })}.signature`;

const sessionBody = (expiresAt: number) => ({ access_token: jwt(expiresAt), token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: "refresh-placeholder", user: USER });
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const inAnHour = (): number => Math.floor(Date.now() / 1000) + 3600;

function gatewayAnswering(respond: (url: string) => Response | Promise<Response>, restoreTimeoutMs = 3_000) {
  const seen: string[] = [];
  let loads = 0;
  const fetch = async (input: RequestInfo | URL): Promise<Response> => {
    seen.push(String(input));
    return respond(String(input));
  };
  const load = async (): Promise<typeof sdk> => {
    loads += 1;
    return { ...sdk, createClient: ((url: string, key: string, options?: object) => sdk.createClient(url, key, { ...options, global: { fetch } })) as typeof sdk.createClient };
  };
  const gateway = createSupabaseGateway(CONFIG, { load, storage: localStorage, restoreTimeoutMs });
  return { gateway, seen, loads: () => loads };
}

afterEach(() => localStorage.clear());

describe("configuration", () => {
  it("accepts a https project and a local one, and nothing else", () => {
    expect(parseSupabaseConfig({ url: "https://abc.supabase.co", key: "k" })).toEqual({ url: "https://abc.supabase.co", key: "k" });
    expect(parseSupabaseConfig({ url: "http://127.0.0.1:54321", key: "k" })).not.toBeNull();
    expect(parseSupabaseConfig({ url: "http://abc.supabase.co", key: "k" })).toBeNull();
    expect(parseSupabaseConfig({ url: "not a url", key: "k" })).toBeNull();
  });

  it("missing or empty values mean local-only, never an error", () => {
    expect(parseSupabaseConfig({})).toBeNull();
    expect(parseSupabaseConfig({ url: "", key: "" })).toBeNull();
    expect(parseSupabaseConfig({ url: "https://abc.supabase.co", key: "  " })).toBeNull();
  });
});

describe("sign in", () => {
  it("returns the session and keeps it on the device", async () => {
    const { gateway, seen } = gatewayAnswering(() => json(200, sessionBody(inAnHour())));
    const result = await gateway.signIn(USER.email, "secret");
    expect(result).toMatchObject({ ok: true, value: { userId: USER.id, email: USER.email } });
    expect(seen[0]).toBe(`${CONFIG.url}/auth/v1/token?grant_type=password`);
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).not.toBeNull();
  });

  it("tells a wrong password apart", async () => {
    const { gateway } = gatewayAnswering(() => json(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }));
    expect(await gateway.signIn(USER.email, "wrong")).toMatchObject({ ok: false, error: { code: "invalid-credentials" } });
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it("tells a network failure apart, and too many attempts apart", async () => {
    const offline = gatewayAnswering(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await offline.gateway.signIn(USER.email, "x")).toMatchObject({ ok: false, error: { code: "network" } });
    const limited = gatewayAnswering(() => json(429, { code: 429, error_code: "over_request_rate_limit", msg: "Too many requests" }));
    expect(await limited.gateway.signIn(USER.email, "x")).toMatchObject({ ok: false, error: { code: "rate-limited" } });
  });

  it("any other refusal is reported as unknown with the server's words", async () => {
    const { gateway } = gatewayAnswering(() => json(422, { code: 422, error_code: "validation_failed", msg: "boom" }));
    expect(await gateway.signIn(USER.email, "x")).toMatchObject({ ok: false, error: { code: "unknown", message: "boom" } });
  });
});

describe("restoring a session", () => {
  it("does not even load supabase-js when nothing is saved", async () => {
    const { gateway, loads } = gatewayAnswering(() => json(500, {}));
    expect(await gateway.restore()).toBeNull();
    expect(loads()).toBe(0);
  });

  it("resumes the saved session of an earlier visit", async () => {
    const first = gatewayAnswering(() => json(200, sessionBody(inAnHour())));
    await first.gateway.signIn(USER.email, "secret");
    const second = gatewayAnswering(() => json(500, {}));
    expect(await second.gateway.restore()).toMatchObject({ userId: USER.id, email: USER.email });
    expect(second.seen).toEqual([]);
  });

  it("offline with an expired token the device stays signed in, so the sync can report offline", async () => {
    const stale = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionBody(stale)));
    const { gateway } = gatewayAnswering(() => Promise.reject(new TypeError("Failed to fetch")), 200);
    expect(await gateway.restore()).toMatchObject({ userId: USER.id, email: USER.email });
  });

  it("an expired token that the server refuses to renew means signed out", async () => {
    const stale = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionBody(stale)));
    const { gateway } = gatewayAnswering(() => json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }));
    expect(await gateway.restore()).toBeNull();
  });
});

describe("sign out", () => {
  it("clears the session on this device even when the network is down", async () => {
    const first = gatewayAnswering(() => json(200, sessionBody(inAnHour())));
    await first.gateway.signIn(USER.email, "secret");
    const offline = gatewayAnswering(() => Promise.reject(new TypeError("Failed to fetch")), 200);
    await offline.gateway.restore();
    await offline.gateway.signOut();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(await offline.gateway.restore()).toBeNull();
  });

  it("does not report its own sign-out as a lost session", async () => {
    const { gateway } = gatewayAnswering(() => json(200, sessionBody(inAnHour())));
    let lost = 0;
    gateway.onSessionLost(() => (lost += 1));
    await gateway.signIn(USER.email, "secret");
    await gateway.signOut();
    expect(lost).toBe(0);
  });
});
