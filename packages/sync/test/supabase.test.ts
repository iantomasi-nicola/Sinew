import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createSupabaseTransport } from "../src/transport";

/**
 * The real supabase-js client (devDependency only: the package never imports
 * it) passes as `SupabaseRpcClient`, and its replies, errors and fetch
 * failures map as documented. The network is a fake `fetch`: nothing leaves
 * the process, and the key is a placeholder.
 */
const URL = "http://127.0.0.1:54321";
const KEY = "test-placeholder-key";

function transportAnswering(respond: (url: string, body: unknown) => Response | Promise<Response>) {
  const seen: { url: string; body: unknown }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    seen.push({ url, body });
    return respond(url, body);
  };
  const client = createClient(URL, KEY, { global: { fetch }, auth: { persistSession: false, autoRefreshToken: false } });
  return { transport: createSupabaseTransport(client), seen };
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("createSupabaseTransport over supabase-js", () => {
  it("calls the RPC endpoints with the SQL argument names", async () => {
    const { transport, seen } = transportAnswering(() => json(200, { rows: [], nextCursor: 3, hasMore: false, serverTime: 1 }));
    const page = await transport.pull(3, 50);
    expect(page.ok).toBe(true);
    expect(seen).toEqual([{ url: `${URL}/rest/v1/rpc/pull_records`, body: { cursor: 3, lim: 50 } }]);
  });

  it("maps a PostgREST error body to its SQLSTATE", async () => {
    const { transport } = transportAnswering(() => json(400, { code: "22023", message: "pull_records: lim must be between 1 and 1000", details: null, hint: null }));
    const page = await transport.pull(0, 1);
    expect(page.ok ? "ok" : page.error.code).toBe("rejected-request");
  });

  it("maps an expired session to unauthorized", async () => {
    const { transport } = transportAnswering(() => json(401, { code: "PGRST301", message: "JWT expired", details: null, hint: null }));
    const page = await transport.pull(0, 1);
    expect(page.ok ? "ok" : page.error.code).toBe("unauthorized");
  });

  it("maps a failed fetch to network, without throwing", async () => {
    const { transport } = transportAnswering(() => Promise.reject(new TypeError("fetch failed")));
    const page = await transport.pull(0, 1);
    expect(page.ok ? "ok" : page.error.code).toBe("network");
  });
});
