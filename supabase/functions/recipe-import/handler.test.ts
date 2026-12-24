import { describe, expect, it, vi } from "vitest";
import { ErrorReplySchema, ReplySchema } from "../_shared/contract.ts";
import { createHandler, type HandlerDeps } from "./handler.ts";

const PAGE = `<html><head><script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", name: "Torta finta", recipeIngredient: ["200 g farina"] })}</script></head></html>`;

function deps(over: Partial<HandlerDeps> = {}): HandlerDeps & { readonly fetch: ReturnType<typeof vi.fn>; readonly consumeQuota: ReturnType<typeof vi.fn> } {
  return {
    fetch: vi.fn(async () => new Response(PAGE, { status: 200, headers: { "content-type": "text/html" } })),
    resolve: async () => ["93.184.216.34"],
    authenticate: async (token) => (token === "user-token" ? "11111111-1111-4111-8111-111111111111" : null),
    consumeQuota: vi.fn(async () => true),
    ...over,
  } as HandlerDeps & { readonly fetch: ReturnType<typeof vi.fn>; readonly consumeQuota: ReturnType<typeof vi.fn> };
}

const call = (handler: (r: Request) => Promise<Response>, body: unknown, headers: Record<string, string> = { authorization: "Bearer user-token" }, method = "POST") =>
  handler(new Request("https://x.supabase.co/functions/v1/recipe-import", { method, headers: { "content-type": "application/json", ...headers }, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : null }));

const errorOf = async (response: Response) => ErrorReplySchema.parse(await response.json()).error;

describe("recipe-import handler", () => {
  it("reads the recipe of a page and replies with the validated contract", async () => {
    const d = deps();
    const response = await call(createHandler(d), { url: "https://Ricette.Example.com/torta" });
    expect(response.status).toBe(200);
    const reply = ReplySchema.parse(await response.json());
    expect(reply.kind).toBe("schema");
    expect(reply.host).toBe("ricette.example.com");
    expect(JSON.parse(reply.text)).toEqual({ name: "Torta finta", recipeIngredient: ["200 g farina"] });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(d.consumeQuota).toHaveBeenCalledWith("user-token");
  });

  it("answers the browser's preflight and only accepts POST", async () => {
    const h = createHandler(deps());
    const pre = await call(h, null, {}, "OPTIONS");
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toContain("authorization");
    const get = await call(h, null, { authorization: "Bearer user-token" }, "GET");
    expect(get.status).toBe(405);
  });

  describe("who may ask", () => {
    it.each([
      ["no header", {}],
      ["not a bearer", { authorization: "Basic abc" }],
      ["the anon key or any token that is not a signed-in user", { authorization: "Bearer anon-key" }],
    ])("%s is 401 and nothing is downloaded or counted", async (_name, headers) => {
      const d = deps();
      const response = await call(createHandler(d), { url: "https://ricette.example.com/a" }, headers);
      expect(response.status).toBe(401);
      expect(await errorOf(response)).toBe("unauthorized");
      expect(d.fetch).not.toHaveBeenCalled();
      expect(d.consumeQuota).not.toHaveBeenCalled();
    });

    it("an authentication service that is down is 503, not an open door", async () => {
      const d = deps({ authenticate: async () => { throw new Error("down"); } });
      const response = await call(createHandler(d), { url: "https://ricette.example.com/a" });
      expect(response.status).toBe(503);
      expect(d.fetch).not.toHaveBeenCalled();
    });
  });

  describe("the limit per user", () => {
    it("refuses with 429 before downloading anything", async () => {
      const d = deps({ consumeQuota: vi.fn(async () => false) });
      const response = await call(createHandler(d), { url: "https://ricette.example.com/a" });
      expect(response.status).toBe(429);
      expect(await errorOf(response)).toBe("rate-limited");
      expect(d.fetch).not.toHaveBeenCalled();
    });

    it("a quota check that fails closes the door (503) instead of leaving it open", async () => {
      for (const quota of [vi.fn(async () => "error" as const), vi.fn(async () => { throw new Error("db"); })]) {
        const d = deps({ consumeQuota: quota });
        const response = await call(createHandler(d), { url: "https://ricette.example.com/a" });
        expect(response.status).toBe(503);
        expect(d.fetch).not.toHaveBeenCalled();
      }
    });

    it("a request that is malformed does not spend the quota", async () => {
      const d = deps();
      await call(createHandler(d), { nope: 1 });
      expect(d.consumeQuota).not.toHaveBeenCalled();
    });
  });

  describe("bad requests", () => {
    it.each([["not json", "{broken"], ["no url", {}], ["extra field", { url: "https://a.example.com/", extra: 1 }], ["url not a string", { url: 5 }], ["url too long", { url: `https://a.example.com/${"a".repeat(2_100)}` }]])("%s is 400", async (_n, body) => {
      const response = await call(createHandler(deps()), body);
      expect(response.status).toBe(400);
      expect(await errorOf(response)).toBe("bad-request");
    });
  });

  describe("protections, as the person sees them", () => {
    it.each([
      ["http://127.0.0.1/", "forbidden-host", 400],
      ["http://169.254.169.254/latest/meta-data/", "forbidden-host", 400],
      ["http://10.0.0.1/", "forbidden-host", 400],
      ["file:///etc/passwd", "unsupported-scheme", 400],
      ["https://user:pw@example.com/", "credentials", 400],
      ["https://example.com:8080/", "unsupported-port", 400],
    ] as const)("%s → %s", async (url, code, status) => {
      const d = deps();
      const response = await call(createHandler(d), { url });
      expect(response.status).toBe(status);
      expect(await errorOf(response)).toBe(code);
      expect(d.fetch).not.toHaveBeenCalled();
    });

    it("a redirect to a private address is not followed", async () => {
      const d = deps({ fetch: vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } })) });
      const response = await call(createHandler(d), { url: "https://a.example.com/" });
      expect(await errorOf(response)).toBe("redirect-invalid");
      expect(d.fetch).toHaveBeenCalledTimes(1);
    });

    it("a page without a recipe is 422, a non-text file 415, a slow site 504", async () => {
      const none = deps({ fetch: vi.fn(async () => new Response("<p>poco</p>", { status: 200, headers: { "content-type": "text/html" } })) });
      expect((await call(createHandler(none), { url: "https://a.example.com/" })).status).toBe(422);
      const pdf = deps({ fetch: vi.fn(async () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } })) });
      expect((await call(createHandler(pdf), { url: "https://a.example.com/" })).status).toBe(415);
      const slow = deps({ fetch: vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_r, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))), limits: { maxRedirects: 3, timeoutMs: 20, maxBytes: 1000 } });
      expect((await call(createHandler(slow), { url: "https://a.example.com/" })).status).toBe(504);
    });

    it("an enormous page is cut, not refused, and its recipe at the top is still read", async () => {
      const big = `${PAGE}${"x".repeat(5_000_000)}`;
      const d = deps({ fetch: vi.fn(async () => new Response(big, { status: 200, headers: { "content-type": "text/html" } })), limits: { maxRedirects: 3, timeoutMs: 5_000, maxBytes: 100_000 } });
      const response = await call(createHandler(d), { url: "https://a.example.com/" });
      expect(response.status).toBe(200);
      expect(ReplySchema.parse(await response.json()).kind).toBe("schema");
    });
  });
});
