import { pickAiResult, shouldTryNext, type AiAnswerError, type AiAttempt, type AiFailure, type AiPick } from "@sinew/data";
import { err, type Result } from "@sinew/domain";
import type { AiClient, AiRequest } from "./client";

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
