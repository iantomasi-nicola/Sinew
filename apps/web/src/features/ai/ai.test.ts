import { parseAiPhotoFood } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { askAi } from "./ask";
import { err, ok } from "@sinew/domain";
import { createFetchAiClient, type AiClient, type AiRequest } from "./client";
import { cleanKey, maskKey } from "./services";

/*
  The AI client over a fake fetch: no network and no real key. The key below is invented.
*/

const KEY = "test-key-not-real-0123456789";
const SECRETS = { "ai.gemini.key": KEY };

const REQUEST: AiRequest = { system: "system text", text: "data text", images: [{ mime: "image/jpeg", base64: "AAAA" }] };

const READING = { name: { value: "Biscotti finti", state: "read" }, per100: { kcal: { value: 452, state: "read" } }, confidence: "high" };
const answerOf = (text: string, modelVersion?: string) => ({ candidates: [{ content: { parts: [{ text }] } }], ...(modelVersion === undefined ? {} : { modelVersion }) });

interface Call {
  readonly url: string;
  readonly init: RequestInit;
}

/** A fetch that answers in turn from a script of [status, body] (or a function), and records what it was asked. */
function fakeFetch(script: readonly (readonly [number, unknown] | "network" | "hang")[]) {
  const calls: Call[] = [];
  let n = 0;
  const run = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(input), init: init ?? {} });
    const step = script[Math.min(n++, script.length - 1)];
    if (step === "network") throw new TypeError("Failed to fetch");
    if (step === "hang") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    const [status, body] = step as readonly [number, unknown];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { fetch: run, calls };
}

const clientOver = (fetch: typeof globalThis.fetch, secrets: Record<string, string> = SECRETS, timeoutMs?: number) =>
  createFetchAiClient({ fetch, readSecrets: async () => secrets, ...(timeoutMs === undefined ? {} : { timeoutMs }) });

describe("the count of the tokens", () => {
  it("is passed on when the service gives a plausible one, and absent otherwise", async () => {
    const countOf = async (usage: unknown) => {
      const done = await clientOver(fakeFetch([[200, { ...answerOf("{}"), usageMetadata: usage }]]).fetch).complete({ provider: "gemini", model: "m" }, REQUEST);
      return done.ok ? done.value.tokens : "failed";
    };
    expect(await countOf({ promptTokenCount: 900, totalTokenCount: 1234 })).toBe(1234);
    expect(await countOf({ totalTokenCount: "many" })).toBeUndefined();
    expect(await countOf(undefined)).toBeUndefined();
  });
});

describe("keys", () => {
  it("accepts a key without spaces and of a plausible length, trims it, and refuses the rest", () => {
    expect(cleanKey(`  ${KEY}\n`)).toBe(KEY);
    expect(cleanKey("short")).toBeNull();
    expect(cleanKey("has a space inside the key text")).toBeNull();
    expect(cleanKey("x".repeat(400))).toBeNull();
  });
  it("shows the start and the end of a key and never the whole of it", () => {
    expect(maskKey(KEY)).toBe("test••••6789");
    expect(maskKey(KEY)).not.toContain(KEY.slice(5, 20));
    expect(maskKey("abc")).toBe("••••");
  });
});

describe("the Gemini client", () => {
  it("sends the key in a header and never in the address, with the photos and the instructions", async () => {
    const { fetch, calls } = fakeFetch([[200, answerOf(JSON.stringify(READING))]]);
    const client = clientOver(fetch);
    const [first] = await client.services();
    expect(first).toEqual({ provider: "gemini", model: "gemini-flash-latest" });
    const done = await client.complete(first!, REQUEST);
    expect(done.ok && done.value.text).toBe(JSON.stringify(READING));
    const call = calls[0]!;
    expect(call.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent");
    expect(call.url).not.toContain(KEY);
    expect((call.init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    const body = JSON.parse(String(call.init.body)) as { systemInstruction: { parts: { text: string }[] }; contents: { parts: Record<string, unknown>[] }[]; generationConfig: Record<string, unknown> };
    expect(body.systemInstruction.parts[0]?.text).toBe("system text");
    expect(body.contents[0]?.parts[0]).toEqual({ text: "data text" });
    expect(body.contents[0]?.parts[1]).toEqual({ inline_data: { mime_type: "image/jpeg", data: "AAAA" } });
    expect(body.generationConfig["responseMimeType"]).toBe("application/json");
  });

  it("offers no service without a key, and says so", async () => {
    const { fetch, calls } = fakeFetch([[200, {}]]);
    const client = clientOver(fetch, {});
    expect(await client.services()).toEqual([]);
    const asked = await askAi(client, REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.error.kind).toBe("no-service");
    expect(calls).toHaveLength(0);
  });

  it("reads the answer when the model writes prose and a code fence around the JSON", async () => {
    const text = `Ecco il risultato:\n\`\`\`json\n${JSON.stringify(READING)}\n\`\`\`\nSpero sia utile {non json}.`;
    const { fetch } = fakeFetch([[200, answerOf(text, "gemini-3-flash-001")]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(asked.ok).toBe(true);
    if (!asked.ok) return;
    expect(asked.value.model).toBe("gemini-3-flash-001");
    expect(asked.value.value.answer.name).toEqual({ value: "Biscotti finti", state: "read" });
  });

  it("reads messy numbers: a decimal comma, a unit, a tilde", async () => {
    const messy = { per100: { kcal: { value: "452 kcal", state: "read" }, protein: { value: "7,5 g", state: "read" }, fat: { value: "~21", state: "estimated" } } };
    const { fetch } = fakeFetch([[200, answerOf(JSON.stringify(messy))]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(asked.ok).toBe(true);
    if (!asked.ok) return;
    expect(asked.value.value.answer.per100).toEqual({ kcal: { value: 452, state: "read" }, protein: { value: 7.5, state: "read" }, fat: { value: 21, state: "estimated" } });
  });

  it("goes to the next model when the first is out of quota, and says which answered", async () => {
    const { fetch, calls } = fakeFetch([[429, { error: { message: "Resource exhausted" } }], [200, answerOf(JSON.stringify(READING))]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(asked.ok).toBe(true);
    if (!asked.ok) return;
    expect(asked.value.model).toBe("gemini-flash-lite-latest");
    expect(asked.value.tried.map((t) => t.outcome)).toEqual(["rate-limited", "ok"]);
    expect(calls.map((c) => c.url.split("/models/")[1])).toEqual(["gemini-flash-latest:generateContent", "gemini-flash-lite-latest:generateContent"]);
  });

  it("goes to the next model on a server error, and on an answer nobody can read", async () => {
    const { fetch } = fakeFetch([[503, "<html>down</html>"], [200, answerOf("sorry, I cannot")]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.tried.map((t) => t.outcome)).toEqual(["server", "invalid-json"]);
  });

  it("says «every service is out of quota» when all answer 429", async () => {
    const { fetch } = fakeFetch([[429, {}]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.error.kind).toBe("rate-limited");
    expect(!asked.ok && asked.error.error.message).toContain("Every AI service");
  });

  it("stops after a refused key instead of repeating it on the other models of the same provider", async () => {
    const { fetch, calls } = fakeFetch([[400, { error: { message: "API key not valid. Please pass a valid API key." } }]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.error.kind).toBe("auth");
    expect(calls).toHaveLength(1);
  });

  it("never puts the text of the provider's error, nor the key, in the message", async () => {
    const { fetch } = fakeFetch([[500, { error: { message: `leaked ${KEY} and the prompt text` } }]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(asked.ok).toBe(false);
    if (asked.ok) return;
    const everything = JSON.stringify(asked.error);
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain("leaked");
  });

  it("reports a lost connection as a network error and tries the next model", async () => {
    const { fetch } = fakeFetch(["network", [200, answerOf(JSON.stringify(READING))]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(asked.ok && asked.value.tried.map((t) => t.outcome)).toEqual(["network", "ok"]);
  });

  it("gives up on a service that does not answer in time", async () => {
    const { fetch } = fakeFetch(["hang"]);
    const asked = await askAi(clientOver(fetch, SECRETS, 20), REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.error.kind).toBe("timeout");
  });

  it("stops the whole chain when the person stops it", async () => {
    const { fetch, calls } = fakeFetch(["hang"]);
    const stop = new AbortController();
    const pending = askAi(clientOver(fetch), { ...REQUEST, signal: stop.signal }, parseAiPhotoFood);
    setTimeout(() => stop.abort(), 10);
    const asked = await pending;
    expect(!asked.ok && asked.error.error.kind).toBe("aborted");
    expect(calls).toHaveLength(1);
  });

  it("does not even start when it was stopped already", async () => {
    const { fetch, calls } = fakeFetch([[200, answerOf("{}")]]);
    const stop = new AbortController();
    stop.abort();
    const asked = await askAi(clientOver(fetch), { ...REQUEST, signal: stop.signal }, parseAiPhotoFood);
    expect(!asked.ok && asked.error.error.kind).toBe("aborted");
    expect(calls).toHaveLength(0);
  });

  it("treats a blocked or empty answer as «no answer», not as a crash", async () => {
    const { fetch } = fakeFetch([[200, { promptFeedback: { blockReason: "SAFETY" } }], [200, { candidates: [] }]]);
    const asked = await askAi(clientOver(fetch), REQUEST, parseAiPhotoFood);
    expect(!asked.ok && asked.error.tried.map((t) => t.outcome)).toEqual(["empty", "empty"]);
  });

  it("checks a key by listing one model, with no quota used and the key in the header", async () => {
    const { fetch, calls } = fakeFetch([[200, { models: [] }], [403, { error: { message: "API key not valid" } }]]);
    const client = clientOver(fetch);
    const good = await client.check("gemini");
    expect(good.ok).toBe(true);
    expect(calls[0]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    expect(calls[0]?.init.method).toBe("GET");
    const bad = await client.check("gemini");
    expect(!bad.ok && bad.error.kind).toBe("http");
  });
});

describe("a quick request (a small text task where waiting matters)", () => {
  const QUICK: AiRequest = { system: "s", text: "t", images: [], quick: true };
  const bodyOf = (call: Call) => JSON.parse(String(call.init.body)) as { generationConfig: Record<string, unknown> };

  it("asks the model to think as little as it can, with a smaller answer", async () => {
    const { fetch, calls } = fakeFetch([[200, answerOf("{}")]]);
    const done = await clientOver(fetch).complete({ provider: "gemini", model: "gemini-flash-lite-latest" }, QUICK);
    expect(done.ok).toBe(true);
    expect(bodyOf(calls[0]!).generationConfig).toMatchObject({ thinkingConfig: { thinkingLevel: "minimal" }, maxOutputTokens: 2048 });
  });

  it("a model that refuses the field (400) gets the next variant at once, and the one that worked is remembered", async () => {
    const refused = [400, { error: { message: "Unknown name thinkingLevel: Cannot find field." } }] as const;
    const { fetch, calls } = fakeFetch([refused, [200, answerOf("{}")], [200, answerOf("{}")]]);
    const client = clientOver(fetch);
    const service = { provider: "gemini", model: "gemini-flash-latest" } as const;
    expect((await client.complete(service, QUICK)).ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(bodyOf(calls[0]!).generationConfig["thinkingConfig"]).toEqual({ thinkingLevel: "minimal" });
    expect(bodyOf(calls[1]!).generationConfig["thinkingConfig"]).toEqual({ thinkingBudget: 0 });
    expect((await client.complete(service, QUICK)).ok).toBe(true);
    expect(calls).toHaveLength(3);
    expect(bodyOf(calls[2]!).generationConfig["thinkingConfig"]).toEqual({ thinkingBudget: 0 });
  });

  it("when every variant is refused the last one leaves the field out, and a refused key is not retried", async () => {
    const refused = [400, { error: { message: "bad field" } }] as const;
    const { fetch, calls } = fakeFetch([refused, refused, [200, answerOf("{}")]]);
    expect((await clientOver(fetch).complete({ provider: "gemini", model: "m" }, QUICK)).ok).toBe(true);
    expect(calls).toHaveLength(3);
    expect(bodyOf(calls[2]!).generationConfig["thinkingConfig"]).toBeUndefined();

    const key = fakeFetch([[400, { error: { message: "API key not valid. Please pass a valid API key." } }]]);
    const failed = await clientOver(key.fetch).complete({ provider: "gemini", model: "m" }, QUICK);
    expect(!failed.ok && failed.error.kind).toBe("auth");
    expect(key.calls).toHaveLength(1);
  });

  it("has its own shorter time limit, and a normal request sends no thinking field", async () => {
    const hang = fakeFetch(["hang"]);
    const slow = await createFetchAiClient({ fetch: hang.fetch, readSecrets: async () => SECRETS, quickTimeoutMs: 20 }).complete({ provider: "gemini", model: "m" }, QUICK);
    expect(!slow.ok && slow.error.kind).toBe("timeout");
    const normal = fakeFetch([[200, answerOf("{}")]]);
    await clientOver(normal.fetch).complete({ provider: "gemini", model: "m" }, REQUEST);
    expect(bodyOf(normal.calls[0]!).generationConfig).toMatchObject({ maxOutputTokens: 4096 });
    expect(bodyOf(normal.calls[0]!).generationConfig["thinkingConfig"]).toBeUndefined();
  });

  it("goes to the lightest model first, and to the next one if that is slow", async () => {
    const seen: string[] = [];
    const fake: AiClient = {
      services: async () => [
        { provider: "gemini", model: "big" },
        { provider: "gemini", model: "light" },
      ],
      complete: async (service) => {
        seen.push(service.model);
        return service.model === "light" ? err({ kind: "timeout", message: "slow" }) : ok({ text: "{\"x\":1}", model: service.model });
      },
      check: async () => ok(undefined),
    };
    const done = await askAi(fake, QUICK, (text) => ok(text));
    expect(seen).toEqual(["light", "big"]);
    expect(done.ok && done.value.model).toBe("big");
    seen.length = 0;
    await askAi(fake, { ...QUICK, quick: false }, (text) => ok(text));
    expect(seen).toEqual(["big"]);
  });
});
