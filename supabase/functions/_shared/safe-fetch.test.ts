import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LIMITS, fetchPage, type SafeFetchDeps } from "./safe-fetch.ts";

const html = (body = "<p>ciao</p>", type = "text/html; charset=utf-8") => new Response(body, { status: 200, headers: { "content-type": type } });
const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } });

/** Fake network: a table of pages by address and a table of DNS answers by name. Nothing leaves the process. */
function world(pages: Record<string, () => Response>, dns: Record<string, readonly string[]> = {}): SafeFetchDeps & { readonly fetch: ReturnType<typeof vi.fn>; readonly resolve: ReturnType<typeof vi.fn> } {
  return {
    fetch: vi.fn(async (url: string) => {
      const make = pages[url];
      if (make === undefined) throw new TypeError(`no route for ${url}`);
      return make();
    }),
    resolve: vi.fn(async (host: string) => {
      const found = dns[host] ?? ["93.184.216.34"];
      return found;
    }),
  };
}

describe("fetchPage", () => {
  it("reads a public page, asks without cookies and follows no redirect by itself", async () => {
    const w = world({ "https://ricette.example.com/torta": () => html("<h1>Torta</h1>") });
    const r = await fetchPage("https://ricette.example.com/torta", w);
    expect(r.ok && r.html).toBe("<h1>Torta</h1>");
    expect(r.ok && r.finalUrl.hostname).toBe("ricette.example.com");
    expect(w.fetch).toHaveBeenCalledWith("https://ricette.example.com/torta", expect.objectContaining({ redirect: "manual", credentials: "omit", method: "GET" }));
    const init = w.fetch.mock.calls[0]?.[1] as RequestInit;
    expect(Object.keys(init.headers as Record<string, string>).map((h) => h.toLowerCase())).not.toContain("cookie");
    expect(Object.keys(init.headers as Record<string, string>).map((h) => h.toLowerCase())).not.toContain("authorization");
  });

  describe("addresses that must never be contacted", () => {
    it.each(["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.1.2.3/", "http://[::1]/", "http://localhost/admin"])("%s is refused before any network call", async (url) => {
      const w = world({});
      const r = await fetchPage(url, w);
      expect(r).toEqual({ ok: false, problem: "forbidden-host" });
      expect(w.resolve).not.toHaveBeenCalled();
      expect(w.fetch).not.toHaveBeenCalled();
    });

    it("refuses a public-looking name that resolves to a private address, and one private answer among public ones", async () => {
      for (const answers of [["10.0.0.5"], ["169.254.169.254"], ["93.184.216.34", "127.0.0.1"], ["::1"], ["::ffff:192.168.0.1"], ["fd00::1"]]) {
        const w = world({ "https://evil.example.com/": () => html() }, { "evil.example.com": answers });
        expect(await fetchPage("https://evil.example.com/", w), answers.join()).toEqual({ ok: false, problem: "forbidden-host" });
        expect(w.fetch).not.toHaveBeenCalled();
      }
    });

    it("a name that does not resolve, or whose DNS fails, is dns-failed", async () => {
      expect(await fetchPage("https://nx.example.com/", world({}, { "nx.example.com": [] }))).toEqual({ ok: false, problem: "dns-failed" });
      const w = world({});
      w.resolve.mockRejectedValue(new Error("SERVFAIL"));
      expect(await fetchPage("https://nx.example.com/", w)).toEqual({ ok: false, problem: "dns-failed" });
    });
  });

  describe("redirects", () => {
    it("follows a few, resolving and validating every hop", async () => {
      const w = world({
        "https://a.example.com/": () => redirect("https://b.example.com/x"),
        "https://b.example.com/x": () => redirect("/final"),
        "https://b.example.com/final": () => html("<p>fine</p>"),
      });
      const r = await fetchPage("https://a.example.com/", w);
      expect(r.ok && r.html).toBe("<p>fine</p>");
      expect(r.ok && r.finalUrl.toString()).toBe("https://b.example.com/final");
      expect(w.resolve.mock.calls.map((c) => c[0])).toEqual(["a.example.com", "a.example.com", "b.example.com", "b.example.com", "b.example.com", "b.example.com"]); // each hop: before the request and again before the response is used
    });

    it.each(["http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/", "file:///etc/passwd", "http://[::1]/", "http://user:pw@example.com/"])("a redirect to %s is not followed", async (target) => {
      const w = world({ "https://a.example.com/": () => redirect(target) });
      expect(await fetchPage("https://a.example.com/", w)).toEqual({ ok: false, problem: "redirect-invalid" });
      expect(w.fetch).toHaveBeenCalledTimes(1);
    });

    it("a redirect to a name that resolves to a private address is not followed (the DNS answer is checked on every hop)", async () => {
      const w = world({ "https://a.example.com/": () => redirect("https://internal-alias.example.net/") }, { "internal-alias.example.net": ["10.9.9.9"] });
      expect(await fetchPage("https://a.example.com/", w)).toEqual({ ok: false, problem: "forbidden-host" });
      expect(w.fetch).toHaveBeenCalledTimes(1);
    });

    it("stops after the limit and on a redirect without a target", async () => {
      const loop = world({ "https://a.example.com/": () => redirect("https://a.example.com/") });
      expect(await fetchPage("https://a.example.com/", loop, { ...DEFAULT_LIMITS, maxRedirects: 3 })).toEqual({ ok: false, problem: "too-many-redirects" });
      expect(loop.fetch).toHaveBeenCalledTimes(4);
      const none = world({ "https://a.example.com/": () => new Response(null, { status: 301 }) });
      expect(await fetchPage("https://a.example.com/", none)).toEqual({ ok: false, problem: "redirect-invalid" });
    });
  });

  describe("what comes back", () => {
    it("refuses non-text content without reading it", async () => {
      for (const type of ["image/png", "application/pdf", "application/octet-stream", "video/mp4", "application/json", ""]) {
        const r = await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => html("x", type) }));
        expect(r, type).toEqual({ ok: false, problem: "unsupported-content" });
      }
      expect((await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => html("x", "application/xhtml+xml") }))).ok).toBe(true);
      expect((await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => html("x", "text/plain") }))).ok).toBe(true);
    });

    it("an error status is not-ok", async () => {
      expect(await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => new Response("no", { status: 404 }) }))).toEqual({ ok: false, problem: "not-ok" });
      expect(await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => new Response("no", { status: 500 }) }))).toEqual({ ok: false, problem: "not-ok" });
    });

    it("cuts an enormous body at the limit and stops pulling it (an endless stream does not hang the server)", async () => {
      let pulled = 0;
      const chunk = new TextEncoder().encode("a".repeat(64 * 1024));
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += chunk.byteLength;
          controller.enqueue(chunk);
        },
      });
      const w = world({ "https://a.example.com/": () => new Response(endless, { status: 200, headers: { "content-type": "text/html" } }) });
      const r = await fetchPage("https://a.example.com/", w, { ...DEFAULT_LIMITS, maxBytes: 200_000 });
      expect(r.ok && r.truncated).toBe(true);
      expect(r.ok && r.html.length).toBe(200_000);
      expect(pulled).toBeLessThan(200_000 + 4 * chunk.byteLength);
    });

    it("a body under the limit is whole; the charset of the header is honoured", async () => {
      const latin1 = new Uint8Array([0x63, 0x61, 0x66, 0x66, 0xe8]);
      const r = await fetchPage("https://a.example.com/", world({ "https://a.example.com/": () => new Response(latin1, { status: 200, headers: { "content-type": "text/html; charset=iso-8859-1" } }) }));
      expect(r.ok && r.html).toBe("caffè");
      expect(r.ok && r.truncated).toBe(false);
    });
  });

  describe("time and network", () => {
    it("a site that never answers ends at the deadline", async () => {
      const w = world({});
      w.fetch.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))));
      expect(await fetchPage("https://slow.example.com/", w, { ...DEFAULT_LIMITS, timeoutMs: 30 })).toEqual({ ok: false, problem: "timeout" });
    });

    it("a body that stalls without closing ends at the deadline too", async () => {
      const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => undefined) });
      const w = world({ "https://a.example.com/": () => new Response(stalled, { status: 200, headers: { "content-type": "text/html" } }) });
      expect(await fetchPage("https://a.example.com/", w, { ...DEFAULT_LIMITS, timeoutMs: 50 })).toEqual({ ok: false, problem: "timeout" });
    });

    it("a connection failure is network", async () => {
      expect(await fetchPage("https://down.example.com/", world({}))).toEqual({ ok: false, problem: "network" });
    });
  });

  describe("DNS rebinding (SNW-2501)", () => {
    /** A DNS that answers each name from a script, one answer per question, the last one repeated. */
    function rebinding(answers: readonly (readonly string[])[]) {
      let n = 0;
      return vi.fn(async () => answers[Math.min(n++, answers.length - 1)] ?? []);
    }

    it("a name that turns private between the check and the answer is refused and its body never read", async () => {
      const body = new Response("<p>segreto interno</p>", { status: 200, headers: { "content-type": "text/html" } });
      const cancel = vi.spyOn(body.body as ReadableStream, "cancel");
      const w = world({ "https://ricette.example.com/a": () => body });
      const r = await fetchPage("https://ricette.example.com/a", { ...w, resolve: rebinding([["93.184.216.34"], ["10.0.0.5"]]) });
      expect(r).toEqual({ ok: false, problem: "forbidden-host" });
      expect(cancel).toHaveBeenCalled();
    });

    it("a name whose answers changed to another public address is refused too: the connection cannot be proven to have gone where it was checked", async () => {
      const w = world({ "https://ricette.example.com/a": () => html() });
      const r = await fetchPage("https://ricette.example.com/a", { ...w, resolve: rebinding([["93.184.216.34"], ["93.184.216.99"]]) });
      expect(r).toEqual({ ok: false, problem: "forbidden-host" });
    });

    it("a name that answers the same public addresses (in any order, or fewer) is read", async () => {
      const w = world({ "https://ricette.example.com/a": () => html("<p>ok</p>") });
      const r = await fetchPage("https://ricette.example.com/a", { ...w, resolve: rebinding([["93.184.216.34", "93.184.216.35"], ["93.184.216.35"]]) });
      expect(r.ok && r.html).toBe("<p>ok</p>");
    });

    it("every redirect hop is rechecked on its own", async () => {
      const w = world({ "https://a.example.com/": () => redirect("https://b.example.com/x"), "https://b.example.com/x": () => html() });
      const answers: Record<string, string[][]> = { "a.example.com": [["93.184.216.34"], ["93.184.216.34"]], "b.example.com": [["93.184.216.40"], ["169.254.169.254"]] };
      const seen: Record<string, number> = {};
      const resolve = vi.fn(async (host: string) => answers[host]?.[Math.min(seen[host] = (seen[host] ?? -1) + 1, 1)] ?? []);
      const r = await fetchPage("https://a.example.com/", { ...w, resolve });
      expect(r).toEqual({ ok: false, problem: "forbidden-host" });
    });

    it("a DNS that fails the second time is not an open door", async () => {
      const w = world({ "https://ricette.example.com/a": () => html() });
      let n = 0;
      const resolve = vi.fn(async () => { if (n++ > 0) throw new Error("servfail"); return ["93.184.216.34"]; });
      expect(await fetchPage("https://ricette.example.com/a", { ...w, resolve })).toEqual({ ok: false, problem: "dns-failed" });
    });
  });
});
