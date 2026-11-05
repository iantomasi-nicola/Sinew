/*
  The AI services the app can talk to. Only Gemini for now (the default of the product); the shape keeps room for others.
  A key lives in the device secrets under `secret`, never in a record, a backup, a sync or a log.
*/

export const AI_PROVIDERS = ["gemini"] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export interface AiProviderInfo {
  /** Where the requests go: the only host the content security policy lets this provider reach. */
  readonly host: string;
  /** Name of the device secret that holds the key. */
  readonly secret: string;
  /** Models with vision, from the most capable to the lightest; photo reading tries them in this order, a `quick` text task in the reverse (the other answers when the first is out of quota, down or slow). */
  readonly models: readonly string[];
  /**
   * Pinned models for an ESTIMATE (the values of a food), each with the least thinking it was measured to be good at (5/11/2026,
   * generic foods, kcal error 0 to 12 %). Two models answer in parallel and their answers are compared. Names are pinned on
   * purpose: an alias that moves would change the numbers without a trace.
   */
  readonly estimators: readonly { readonly model: string; readonly thinking: "minimal" | "low" }[];
  /**
   * Pinned models for READING A PHOTO (label, pack, bar code), with the least thinking each was measured to be good at
   * (5/11/2026: a label in 2 to 3 s). The first goes out at once, the second joins if the first is slow or fails. The
   * «latest» aliases are not used here: one of them answered «overloaded» after 2 to 23 s.
   */
  readonly readers: readonly { readonly model: string; readonly thinking: "minimal" | "low" }[];
  /** Where the person gets a key. */
  readonly keyPage: string;
}

export const AI_PROVIDER_INFO: Readonly<Record<AiProviderId, AiProviderInfo>> = {
  gemini: {
    host: "https://generativelanguage.googleapis.com",
    secret: "ai.gemini.key",
    // The «latest» aliases follow the current Flash models, so a retired model name does not break the feature.
    models: ["gemini-flash-latest", "gemini-flash-lite-latest"],
    estimators: [
      { model: "gemini-flash-lite-latest", thinking: "minimal" },
      { model: "gemini-3.5-flash", thinking: "low" },
    ],
    readers: [
      { model: "gemini-3.5-flash", thinking: "low" },
      { model: "gemini-flash-lite-latest", thinking: "minimal" },
    ],
    keyPage: "https://aistudio.google.com/apikey",
  },
};

/** One model of one provider, in the order the person's services are asked. */
export interface AiService {
  readonly provider: AiProviderId;
  readonly model: string;
}

const MIN_KEY_LENGTH = 20;
const MAX_KEY_LENGTH = 300;

/** A key as typed: trimmed, and refused when it cannot be one (a space inside, far too short or long). */
export function cleanKey(text: string): string | null {
  const key = text.trim();
  if (key.length < MIN_KEY_LENGTH || key.length > MAX_KEY_LENGTH || /\s/.test(key)) return null;
  return key;
}

/** What is shown of a saved key: the start and the end, never the whole of it. */
export function maskKey(key: string): string {
  if (key.length <= 12) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}
