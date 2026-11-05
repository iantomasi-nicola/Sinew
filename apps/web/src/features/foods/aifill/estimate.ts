import { pickAiResult, type AiAttempt, type AiError, type AiFailure } from "@sinew/data";
import type { FoodAiContext } from "@sinew/domain";
import { err, ok, type Result } from "@sinew/domain";
import { askAi } from "../../ai/ask";
import type { AiClient } from "../../ai/client";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiService } from "../../ai/services";
import type { Asked } from "./nav";
import { fillRequest } from "./prompt";
import { readFillAnswer } from "./review";

/*
  «Generate with Gemini»: the estimate of a food by two pinned models asked AT THE SAME TIME (the pair is in
  `AI_PROVIDER_INFO.estimators`), each as a small task (temperature 0, the least thinking it was measured to be good
  at). The whole thing is held to a time budget: whoever has answered by then is used; the other is dropped. If neither
  gave a readable answer, the person's other services are tried one after the other in what is left of the time.
*/

/** The whole estimate waits at most this long (two models in parallel, then the fallback chain). */
export const ESTIMATE_BUDGET_MS = 12_000;
/** The fallback chain is only started with at least this much time left. */
const FALLBACK_MIN_MS = 3_000;

export interface EstimateAnswer {
  readonly text: string;
  /** The model as the provider names it. */
  readonly model: string;
}

interface Pinned {
  readonly service: AiService;
  readonly thinking: "minimal" | "low";
}

const timedOutError = (): AiError => ({ kind: "timeout", message: "The AI service took too long to answer" });

export async function runEstimate(
  client: AiClient,
  context: FoodAiContext,
  asked: Asked,
  locale: "it" | "en",
  signal: AbortSignal,
  budgetMs: number = ESTIMATE_BUDGET_MS,
  now: () => number = () => performance.now(),
): Promise<Result<readonly EstimateAnswer[], AiFailure>> {
  const started = now();
  const keyed = new Set((await client.services()).map((s) => s.provider));
  const pinned: Pinned[] = AI_PROVIDERS.filter((p) => keyed.has(p)).flatMap((provider) => AI_PROVIDER_INFO[provider].estimators.map((e): Pinned => ({ service: { provider, model: e.model }, thinking: e.thinking })));

  const budget = AbortSignal.timeout(budgetMs);
  const within = AbortSignal.any([signal, budget]);
  const attempts: AiAttempt<EstimateAnswer>[] = await Promise.all(
    pinned.map(async ({ service, thinking }): Promise<AiAttempt<EstimateAnswer>> => {
      const completion = await client.complete(service, { ...fillRequest(context, asked, locale, within), thinkingLevel: thinking });
      const read = completion.ok ? readFillAnswer(completion.value.text, asked) : completion;
      const model = completion.ok ? completion.value.model : service.model;
      if (completion.ok && read.ok) return { provider: service.provider, model, result: ok({ text: completion.value.text, model }) };
      const error = completion.ok ? (read.ok ? timedOutError() : read.error) : completion.error;
      // The time budget running out is a timeout, not the person stopping.
      return { provider: service.provider, model, result: err(error.kind === "aborted" && budget.aborted && !signal.aborted ? timedOutError() : error) };
    }),
  );

  const answers = attempts.flatMap((a) => (a.result.ok ? [a.result.value] : []));
  if (answers.length > 0) return ok(answers);
  if (signal.aborted) return pickFailure(attempts);

  const left = budgetMs - (now() - started);
  if (left < FALLBACK_MIN_MS) return pickFailure(attempts);
  const chain = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, Math.floor(left)))]);
  const fallback = await askAi(client, fillRequest(context, asked, locale, chain), (text) => {
    const read = readFillAnswer(text, asked);
    return read.ok ? ok({ text }) : read;
  });
  if (fallback.ok) return ok([{ text: fallback.value.value.text, model: fallback.value.model }]);
  return fallback.error.error.kind === "aborted" && chain.aborted && !signal.aborted ? err({ ...fallback.error, error: timedOutError() }) : fallback;
}

function pickFailure(attempts: readonly AiAttempt<EstimateAnswer>[]): Result<never, AiFailure> {
  const picked = pickAiResult(attempts);
  return picked.ok ? err({ error: timedOutError(), tried: [] }) : err(picked.error);
}
