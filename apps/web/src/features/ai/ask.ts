import { pickAiResult, shouldTryNext, type AiAnswerError, type AiAttempt, type AiError, type AiFailure, type AiPick, type AiTried } from "@sinew/data";
import { err, type Result } from "@sinew/domain";
import type { AiClient, AiRequest } from "./client";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiService } from "./services";

/**
 * Asks the person's services in their order and returns the first answer that `read` accepts. A service that is out of
 * quota, down, slow, or that answers in a shape nobody can read hands over to the next one; the person stopping it ends
 * the chain; a `quick` request goes to the lightest model first; a refused key skips the other models of the same provider (they share the key).
 */
export async function askAi<T>(client: AiClient, request: AiRequest, read: (text: string) => Result<T, AiAnswerError>): Promise<Result<AiPick<T>, AiFailure>> {
  // Models are listed from the most capable to the lightest; a quick task starts with the lightest.
  const listed = await client.services();
  const services = request.quick === true ? [...listed].reverse() : listed;
  const attempts: AiAttempt<T>[] = [];
  const refused = new Set<string>();
  for (const service of services) {
    if (refused.has(service.provider)) continue;
    const completion = await client.complete(service, request);
    const result = completion.ok ? read(completion.value.text) : completion;
    attempts.push({ provider: service.provider, model: completion.ok ? completion.value.model : service.model, result });
    if (result.ok) break;
    if (result.error.kind === "auth") refused.add(service.provider);
    if (!shouldTryNext(result.error)) break;
  }
  const picked = pickAiResult(attempts);
  return picked.ok ? picked : err(picked.error);
}

/** A pinned model and the least thinking it was measured to need. */
export interface PinnedModel {
  readonly service: AiService;
  readonly thinking: "minimal" | "low";
}

/** The pinned photo readers of every provider that has a key, in the order they are tried. */
export async function photoReaders(client: AiClient): Promise<readonly PinnedModel[]> {
  const keyed = new Set((await client.services()).map((s) => s.provider));
  return AI_PROVIDERS.filter((p) => keyed.has(p)).flatMap((provider) => AI_PROVIDER_INFO[provider].readers.map((r): PinnedModel => ({ service: { provider, model: r.model }, thinking: r.thinking })));
}

/** The second model joins when the first has not answered after this long. */
export const HEDGE_AFTER_MS = 5_000;
/** The whole question is given up after this long. */
export const HEDGE_BUDGET_MS = 25_000;

export interface HedgedOptions {
  readonly hedgeMs?: number;
  readonly budgetMs?: number;
  /** The person stopping it. */
  readonly signal?: AbortSignal | undefined;
}

/**
 * «Hedged» ask: the first model goes out at once; if it has not answered after `hedgeMs`, or it fails (overloaded, out of
 * quota, unreadable answer), the next one starts, without waiting, while the first keeps running. The first answer `read`
 * accepts wins and the others are cancelled. After `budgetMs` it gives up with a timeout; the person stopping it ends it
 * at once. Nothing here waits for a model that is not needed.
 */
export function askHedged<T>(client: AiClient, plan: readonly PinnedModel[], request: AiRequest, read: (text: string) => Result<T, AiAnswerError>, options: HedgedOptions = {}): Promise<Result<AiPick<T>, AiFailure>> {
  const hedgeMs = options.hedgeMs ?? HEDGE_AFTER_MS;
  const budgetMs = options.budgetMs ?? HEDGE_BUDGET_MS;
  const outer = options.signal;
  return new Promise((resolve) => {
    const cancelAll = new AbortController();
    const attempts: AiAttempt<T>[] = [];
    let launched = 0;
    let settled = 0;
    let done = false;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;

    const triedOf = (): AiTried[] => attempts.map((a) => ({ provider: a.provider, model: a.model, outcome: a.result.ok ? "ok" : a.result.error.kind }));
    const onOuter = (): void => finish(err({ error: { kind: "aborted", message: "Stopped" }, tried: triedOf() }));
    const budgetTimer = setTimeout(() => finish(err({ error: { kind: "timeout", message: "The AI service took too long to answer" } satisfies AiError, tried: triedOf() })), budgetMs);

    function finish(result: Result<AiPick<T>, AiFailure>): void {
      if (done) return;
      done = true;
      clearTimeout(hedgeTimer);
      clearTimeout(budgetTimer);
      outer?.removeEventListener("abort", onOuter);
      cancelAll.abort();
      resolve(result);
    }

    function launch(): boolean {
      const next = plan[launched];
      if (next === undefined || done) return false;
      launched++;
      clearTimeout(hedgeTimer);
      if (launched < plan.length) hedgeTimer = setTimeout(launch, hedgeMs);
      void run(next);
      return true;
    }

    async function run({ service, thinking }: PinnedModel): Promise<void> {
      const completion = await client.complete(service, { ...request, signal: cancelAll.signal, thinkingLevel: thinking });
      if (done) return;
      const result = completion.ok ? read(completion.value.text) : completion;
      attempts.push({ provider: service.provider, model: completion.ok ? completion.value.model : service.model, result });
      if (result.ok) {
        finish(pickAiResult(attempts));
        return;
      }
      settled++;
      if (!shouldTryNext(result.error)) {
        finish(pickAiResult(attempts));
        return;
      }
      // A failure hands over to the next model at once; with none left, the last one standing decides.
      if (!launch() && settled === launched) finish(pickAiResult(attempts));
    }

    if (outer?.aborted === true) {
      onOuter();
      return;
    }
    outer?.addEventListener("abort", onOuter, { once: true });
    if (!launch()) finish(pickAiResult(attempts));
  });
}
