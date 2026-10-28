import { describe, expect, it } from "vitest";
import { createFetchIcuClient } from "./client";
import { answers, BASE, FAKE_ATHLETE, FAKE_KEY, fakeFetch } from "./test-support";

const CREDENTIALS = { athleteId: FAKE_ATHLETE, apiKey: FAKE_KEY };
const RANGES = { events: { oldest: "2026-10-14", newest: "2026-11-25" }, past: { oldest: "2026-07-30", newest: "2026-10-28" } } as never;

describe("intervals.icu client", () => {
  it("only reads: every call is a GET, the key is in the header and never in an address", async () => {
    const fake = fakeFetch(() => answers());
    const result = await createFetchIcuClient({ fetch: fake.fetch }).read(CREDENTIALS, RANGES);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(3);
    for (const call of fake.calls) {
      expect(call.init?.method).toBe("GET");
      expect(call.init?.body).toBeUndefined();
      expect(call.url.href.startsWith(`${BASE}/athlete/${FAKE_ATHLETE}/`)).toBe(true);
      expect(call.url.href).not.toContain(FAKE_KEY);
      expect(new Headers(call.init?.headers).get("Authorization")).toBe(`Basic ${btoa(`API_KEY:${FAKE_KEY}`)}`);
    }
    const byEndpoint = Object.fromEntries(fake.calls.map((c) => [c.url.pathname.split("/").at(-1), c.url.searchParams]));
    expect(byEndpoint["events"]?.get("category")).toBe("WORKOUT");
    expect(byEndpoint["events"]?.get("oldest")).toBe("2026-10-14");
    expect(byEndpoint["events"]?.get("newest")).toBe("2026-11-25");
    expect(byEndpoint["activities"]?.get("oldest")).toBe("2026-07-30");
    expect(byEndpoint["wellness"]?.get("newest")).toBe("2026-10-28");
  });

  it.each([
    [401, "auth"],
    [403, "auth"],
    [404, "not-found"],
    [429, "rate-limited"],
    [503, "server"],
    [400, "http"],
  ] as const)("status %i is %s, and the body of the error is never read", async (status, kind) => {
    let bodyRead = false;
    const response = new Response("secret server text", { status });
    response.text = async () => {
      bodyRead = true;
      return "";
    };
    const fake = fakeFetch(() => response);
    const result = await createFetchIcuClient({ fetch: fake.fetch }).read(CREDENTIALS, RANGES);
    expect(result).toEqual({ ok: false, error: { kind } });
    expect(bodyRead).toBe(false);
  });

  it("tells a network failure, a timeout, a stop and an unreadable answer apart", async () => {
    const network = fakeFetch(() => new TypeError("Failed to fetch"));
    expect(await createFetchIcuClient({ fetch: network.fetch }).read(CREDENTIALS, RANGES)).toEqual({ ok: false, error: { kind: "network" } });

    const never = ((_: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))))) as typeof fetch;
    expect(await createFetchIcuClient({ fetch: never, timeoutMs: 5 }).read(CREDENTIALS, RANGES)).toEqual({ ok: false, error: { kind: "timeout" } });

    const stopped = new AbortController();
    const pending = createFetchIcuClient({ fetch: never, timeoutMs: 5_000 }).read(CREDENTIALS, RANGES, stopped.signal);
    stopped.abort();
    expect(await pending).toEqual({ ok: false, error: { kind: "aborted" } });

    const junk = fakeFetch(() => new Response("<html>", { status: 200 }));
    expect(await createFetchIcuClient({ fetch: junk.fetch }).read(CREDENTIALS, RANGES)).toEqual({ ok: false, error: { kind: "invalid-json" } });
  });

  it("checks the connection with one day of wellness", async () => {
    const fake = fakeFetch(() => answers());
    const result = await createFetchIcuClient({ fetch: fake.fetch }).check(CREDENTIALS, "2026-10-28" as never);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.url.pathname.endsWith("/wellness")).toBe(true);
  });
});
