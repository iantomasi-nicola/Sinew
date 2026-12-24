import { describe, expect, it, vi } from "vitest";
import type { FunctionsClient } from "../../../sync/functions";
import { fetchRecipePage, RECIPE_IMPORT_FUNCTION } from "./page";

const reply = { kind: "schema", text: '{"name":"Torta"}', host: "ricette.example.com" };

/** A function client that answers with `data`, or fails like supabase-js: an HTTP error carries the `Response`, a lost connection carries none. */
function client(answer: { data?: unknown; error?: { message: string; context?: unknown } }): FunctionsClient & { readonly invoke: ReturnType<typeof vi.fn> } {
  return { invoke: vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null })) };
}
const httpError = (code: unknown, status = 400) => ({ message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: code }), { status }) });

describe("fetchRecipePage", () => {
  it("asks the function for the cleaned address and returns what it read, with its host", async () => {
    const functions = client({ data: reply });
    const read = await fetchRecipePage(functions, "Ricette.Example.com/torta?utm_campaign=a&id=2");
    expect(read).toEqual({ ok: true, value: reply });
    expect(functions.invoke).toHaveBeenCalledWith(RECIPE_IMPORT_FUNCTION, expect.objectContaining({ body: { url: "https://ricette.example.com/torta?id=2" } }));
  });

  it("does not call the function for an address that is not a public web page", async () => {
    const functions = client({ data: reply });
    for (const [link, problem] of [["javascript:alert(1)", "unsupported-scheme"], ["https://127.0.0.1/a", "ip-address"], ["", "empty"]] as const) {
      expect(await fetchRecipePage(functions, link)).toEqual({ ok: false, error: problem });
    }
    expect(functions.invoke).not.toHaveBeenCalled();
  });

  it("names what the server said", async () => {
    const run = async (answer: Parameters<typeof client>[0]) => {
      const r = await fetchRecipePage(client(answer), "https://ricette.example.com/a");
      return r.ok ? "ok" : r.error;
    };
    expect(await run({ error: httpError("unauthorized", 401) })).toBe("signed-out");
    expect(await run({ error: httpError("rate-limited", 429) })).toBe("rate-limited");
    expect(await run({ error: httpError("forbidden-host") })).toBe("forbidden-host");
    expect(await run({ error: httpError("dns-failed", 502) })).toBe("dns-failed");
    expect(await run({ error: httpError("too-many-redirects", 502) })).toBe("redirect");
    expect(await run({ error: httpError("not-ok", 502) })).toBe("not-ok");
    expect(await run({ error: httpError("unsupported-content", 415) })).toBe("unsupported-content");
    expect(await run({ error: httpError("timeout", 504) })).toBe("timeout");
    expect(await run({ error: httpError("no-recipe", 422) })).toBe("no-recipe");
    expect(await run({ error: httpError("unavailable", 503) })).toBe("unavailable");
  });

  it("a code it does not know, a broken answer and a reply that breaks the contract are `unavailable`, never a crash", async () => {
    const run = async (answer: Parameters<typeof client>[0]) => {
      const r = await fetchRecipePage(client(answer), "https://ricette.example.com/a");
      return r.ok ? "ok" : r.error;
    };
    expect(await run({ error: httpError("brand-new-code") })).toBe("unavailable");
    expect(await run({ error: { message: "x", context: new Response("<html>gateway</html>", { status: 502 }) } })).toBe("unavailable");
    expect(await run({ data: { kind: "other", text: "x", host: "h" } })).toBe("unavailable");
    expect(await run({ data: { kind: "text", text: "", host: "h" } })).toBe("unavailable");
    expect(await run({ data: "<html>" })).toBe("unavailable");
  });

  it("no answer at all (offline, relay failure, the call throws) is `network`; a stop is `aborted`", async () => {
    const lost = await fetchRecipePage(client({ error: { message: "Failed to send a request to the Edge Function" } }), "https://ricette.example.com/a");
    expect(lost).toEqual({ ok: false, error: "network" });
    const throwing: FunctionsClient = { invoke: () => Promise.reject(new TypeError("Failed to fetch")) };
    expect(await fetchRecipePage(throwing, "https://ricette.example.com/a")).toEqual({ ok: false, error: "network" });
    const stopped = new AbortController();
    stopped.abort();
    expect(await fetchRecipePage(throwing, "https://ricette.example.com/a", stopped.signal)).toEqual({ ok: false, error: "aborted" });
    expect(await fetchRecipePage(client({ error: { message: "aborted" } }), "https://ricette.example.com/a", stopped.signal)).toEqual({ ok: false, error: "aborted" });
  });
});
