import { parseAiPhotoFood, type AiProviderError } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { askHedged, photoReaders, type PinnedModel } from "./ask";
import type { AiClient, AiCompletion, AiRequest } from "./client";

/*
  The hedged question put to the pinned photo readers: answers invented, delays real but short.
*/

const GOOD = JSON.stringify({ name: { value: "Biscotti finti", state: "read" }, per100: { kcal: { value: 452, state: "read" } }, confidence: "high" });
const read = (text: string) => {
  const parsed = parseAiPhotoFood(text);
  return parsed.ok ? ok({ text }) : parsed;
};
const PLAN: readonly PinnedModel[] = [
  { service: { provider: "gemini", model: "first" }, thinking: "low" },
  { service: { provider: "gemini", model: "second" }, thinking: "minimal" },
];
const REQUEST: AiRequest = { system: "s", text: "t", images: [] };

interface Step {
  /** After how long it answers. */
  readonly after: number;
  readonly answer: string | AiProviderError;
}

function client(steps: Readonly<Record<string, Step>>) {
  const calls: { model: string; thinking: string | undefined; startedAt: number; aborted: boolean }[] = [];
  const t0 = Date.now();
  const fake: AiClient = {
    services: async () => [{ provider: "gemini", model: "x" }],
    check: async () => ok(undefined),
    complete: (service, request): Promise<Result<AiCompletion, AiProviderError>> => {
      const call = { model: service.model, thinking: request.thinkingLevel, startedAt: Date.now() - t0, aborted: false };
      calls.push(call);
      const step = steps[service.model];
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (step === undefined) return resolve(err({ kind: "network", message: "x" }));
          resolve(typeof step.answer === "string" ? ok({ text: step.answer, model: service.model }) : err(step.answer));
        }, step?.after ?? 0);
        request.signal?.addEventListener("abort", () => {
          call.aborted = true;
          clearTimeout(timer);
          resolve(err({ kind: "aborted", message: "Stopped" }));
        });
      });
    },
  };
  return { fake, calls };
}

const overloaded: AiProviderError = { kind: "server", status: 503, message: "503" };

describe("askHedged", () => {
  it("uses the first model alone when it answers in time, with its own thinking level", async () => {
    const { fake, calls } = client({ first: { after: 5, answer: GOOD }, second: { after: 5, answer: GOOD } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 60, budgetMs: 1000 });
    expect(picked.ok && picked.value.model).toBe("first");
    expect(calls.map((c) => [c.model, c.thinking])).toEqual([["first", "low"]]);
  });

  it("starts the second model at once when the first is overloaded (503), without waiting", async () => {
    const { fake, calls } = client({ first: { after: 5, answer: overloaded }, second: { after: 5, answer: GOOD } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 500, budgetMs: 2000 });
    expect(picked.ok && picked.value.model).toBe("second");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.startedAt).toBeLessThan(200);
  });

  it("starts the second model in parallel when the first is slow, takes whichever answers first and cancels the other", async () => {
    const { fake, calls } = client({ first: { after: 400, answer: GOOD }, second: { after: 5, answer: GOOD } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 40, budgetMs: 2000 });
    expect(picked.ok && picked.value.model).toBe("second");
    expect(calls[1]?.startedAt).toBeGreaterThanOrEqual(30);
    expect(calls[0]?.aborted).toBe(true);
  });

  it("goes on to the next model when an answer cannot be read", async () => {
    const { fake } = client({ first: { after: 1, answer: "not json at all" }, second: { after: 1, answer: GOOD } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 500, budgetMs: 2000 });
    expect(picked.ok && picked.value.model).toBe("second");
  });

  it("fails with the error of the models when both fail", async () => {
    const { fake } = client({ first: { after: 1, answer: overloaded }, second: { after: 1, answer: overloaded } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 500, budgetMs: 2000 });
    expect(!picked.ok && picked.error.error.kind).toBe("server");
    expect(!picked.ok && picked.error.tried.map((t) => t.outcome)).toEqual(["server", "server"]);
  });

  it("gives up with a timeout after the budget, and cancels what is still running", async () => {
    const { fake, calls } = client({ first: { after: 5000, answer: GOOD }, second: { after: 5000, answer: GOOD } });
    const picked = await askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 20, budgetMs: 120 });
    expect(!picked.ok && picked.error.error.kind).toBe("timeout");
    expect(calls.every((c) => c.aborted)).toBe(true);
  });

  it("ends at once when the person stops it", async () => {
    const { fake, calls } = client({ first: { after: 5000, answer: GOOD }, second: { after: 5000, answer: GOOD } });
    const stop = new AbortController();
    const asked = askHedged(fake, PLAN, REQUEST, read, { hedgeMs: 500, budgetMs: 5000, signal: stop.signal });
    setTimeout(() => stop.abort(), 20);
    const picked = await asked;
    expect(!picked.ok && picked.error.error.kind).toBe("aborted");
    expect(calls[0]?.aborted).toBe(true);
  });

  it("does not even start when it was stopped already", async () => {
    const { fake, calls } = client({ first: { after: 1, answer: GOOD } });
    const stop = new AbortController();
    stop.abort();
    const picked = await askHedged(fake, PLAN, REQUEST, read, { signal: stop.signal });
    expect(!picked.ok && picked.error.error.kind).toBe("aborted");
    expect(calls).toHaveLength(0);
  });
});

describe("the pinned photo readers", () => {
  it("are the pinned fast models, never the moving «latest» flash alias, and only for providers that have a key", async () => {
    const { fake } = client({});
    const plan = await photoReaders(fake);
    expect(plan.map((p) => [p.service.model, p.thinking])).toEqual([
      ["gemini-3.5-flash", "low"],
      ["gemini-flash-lite-latest", "minimal"],
    ]);
    expect(await photoReaders({ ...fake, services: async () => [] })).toEqual([]);
  });
});
