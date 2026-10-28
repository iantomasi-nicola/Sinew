import { aiHttpError, type AiProviderError } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";
import { AI_PROVIDER_INFO, AI_PROVIDERS, type AiProviderId, type AiService } from "./services";

/*
  The AI from the browser. `AiClient` is the port the screens depend on: tests hand them a fake with scripted answers
  and never touch the network. `createFetchAiClient` is the real one: it reads the keys from the device secrets at the
  moment of each call (nothing is kept in memory longer), sends them in a header (never in an address), and turns every
  failure into one of the readable kinds of `AiProviderError`. The text a provider returns for an error is never shown.
*/

export interface AiImage {
  readonly mime: "image/jpeg";
  /** The picture, base64. It exists only for the time of the request. */
  readonly base64: string;
}

export interface AiRequest {
  /** Fixed instructions. */
  readonly system: string;
  /** The data of this request. */
  readonly text: string;
  readonly images: readonly AiImage[];
  readonly signal?: AbortSignal | undefined;
}

export interface AiCompletion {
  readonly text: string;
  /** The model that answered, as the provider names it. */
  readonly model: string;
}

export interface AiClient {
  /** The services that have a key, in the order they are asked. */
  services(): Promise<readonly AiService[]>;
  complete(service: AiService, request: AiRequest): Promise<Result<AiCompletion, AiProviderError>>;
  /** Checks that the key of a provider works, without using any quota. */
  check(provider: AiProviderId, signal?: AbortSignal): Promise<Result<void, AiProviderError>>;
}

export interface FetchAiDeps {
  readonly fetch: typeof fetch;
  /** The device secrets (`store.secrets()`). */
  readonly readSecrets: () => Promise<Readonly<Record<string, string>>>;
  readonly timeoutMs?: number;
  readonly checkTimeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_CHECK_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_TOKENS = 4096;

const noKey = (): AiProviderError => ({ kind: "no-service", message: "Add an AI service in Settings first" });
const stopped = (): AiProviderError => ({ kind: "aborted", message: "Stopped" });

interface Sent {
  readonly status: number;
  readonly body: unknown;
}

/** Sends one request with a time limit; the user's stop and the time limit are told apart. */
async function send(deps: FetchAiDeps, url: string, init: RequestInit & { readonly headers: Readonly<Record<string, string>> }, key: string, timeoutMs: number, outer: AbortSignal | undefined): Promise<Result<Sent, AiProviderError>> {
  const wasStopped = (): boolean => outer?.aborted === true;
  if (wasStopped()) return err(stopped());
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const stop = (): void => controller.abort();
  outer?.addEventListener("abort", stop, { once: true });
  try {
    const response = await deps.fetch(url, { ...init, signal: controller.signal, headers: { ...init.headers, "x-goog-api-key": key } });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return ok({ status: response.status, body });
  } catch {
    if (wasStopped()) return err(stopped());
    return err(timedOut ? { kind: "timeout", message: "The AI service took too long to answer" } : { kind: "network", message: "The AI service could not be reached" });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", stop);
  }
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The provider's own error text, read only to tell a refused key from other failures (`aiHttpError`), never shown. */
function errorHint(body: unknown): string | null {
  if (!isRecord(body) || !isRecord(body["error"])) return null;
  const message = body["error"]["message"];
  return typeof message === "string" ? message : null;
}

/** The text of the first candidate of a Gemini answer, and the model that gave it. An answer with no text is an empty text (the caller reads it as «no answer»). */
function geminiText(body: unknown, requested: string): AiCompletion {
  if (!isRecord(body)) return { text: "", model: requested };
  const candidates = body["candidates"];
  const first = Array.isArray(candidates) ? candidates[0] : undefined;
  const parts = isRecord(first) && isRecord(first["content"]) && Array.isArray(first["content"]["parts"]) ? first["content"]["parts"] : [];
  const text = parts.map((p) => (isRecord(p) && typeof p["text"] === "string" ? p["text"] : "")).join("");
  const version = body["modelVersion"];
  return { text, model: typeof version === "string" && version.trim() !== "" ? version.trim() : requested };
}

export function createFetchAiClient(deps: FetchAiDeps): AiClient {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const checkTimeoutMs = deps.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;

  async function keyOf(provider: AiProviderId): Promise<string | null> {
    const secrets = await deps.readSecrets();
    const key = secrets[AI_PROVIDER_INFO[provider].secret];
    return typeof key === "string" && key.trim() !== "" ? key.trim() : null;
  }

  return {
    async services() {
      const secrets = await deps.readSecrets();
      return AI_PROVIDERS.flatMap((provider) => {
        const key = secrets[AI_PROVIDER_INFO[provider].secret];
        return typeof key === "string" && key.trim() !== "" ? AI_PROVIDER_INFO[provider].models.map((model): AiService => ({ provider, model })) : [];
      });
    },

    async complete(service, request) {
      const key = await keyOf(service.provider);
      if (key === null) return err(noKey());
      const info = AI_PROVIDER_INFO[service.provider];
      const body = {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: "user", parts: [{ text: request.text }, ...request.images.map((image) => ({ inline_data: { mime_type: image.mime, data: image.base64 } }))] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: MAX_OUTPUT_TOKENS },
      };
      const url = `${info.host}/v1beta/models/${encodeURIComponent(service.model)}:generateContent`;
      const sent = await send(deps, url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, key, timeoutMs, request.signal);
      if (!sent.ok) return sent;
      if (sent.value.status < 200 || sent.value.status >= 300) return err(aiHttpError(sent.value.status, errorHint(sent.value.body)));
      return ok(geminiText(sent.value.body, service.model));
    },

    async check(provider, signal) {
      const key = await keyOf(provider);
      if (key === null) return err(noKey());
      // Listing one model needs the key and uses no quota.
      const sent = await send(deps, `${AI_PROVIDER_INFO[provider].host}/v1beta/models?pageSize=1`, { method: "GET", headers: {} }, key, checkTimeoutMs, signal);
      if (!sent.ok) return sent;
      if (sent.value.status < 200 || sent.value.status >= 300) return err(aiHttpError(sent.value.status, errorHint(sent.value.body)));
      return ok(undefined);
    },
  };
}
