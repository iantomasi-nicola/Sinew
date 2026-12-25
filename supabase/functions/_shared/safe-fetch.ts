import { checkUrl, isForbiddenAddress, type UrlProblem } from "./ssrf.ts";

/*
  Downloads one web page for a person, with the protections of a server that fetches on request: every hop is validated and
  its name resolved, every resolved address must be public, redirects are followed by hand (a few, each re-validated),
  there is a deadline, the body is read in a bounded way and only text types are accepted.
  Everything outside this file (network, DNS, clock) arrives as a dependency so that tests run it without any.
*/

export type FetchProblem = UrlProblem | "dns-failed" | "too-many-redirects" | "redirect-invalid" | "not-ok" | "unsupported-content" | "timeout" | "network";

export type PageResult =
  | { readonly ok: true; readonly html: string; readonly finalUrl: URL; readonly truncated: boolean }
  | { readonly ok: false; readonly problem: FetchProblem };

export interface SafeFetchDeps {
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** The IP addresses (v4 and v6) the name resolves to; an empty list or a throw means it does not resolve. */
  readonly resolve: (host: string) => Promise<readonly string[]>;
}

export interface SafeFetchLimits {
  readonly maxRedirects: number;
  readonly timeoutMs: number;
  /** Bytes read from the body; more is cut (a recipe lives at the top of a page) and the stream is cancelled. */
  readonly maxBytes: number;
}

export const DEFAULT_LIMITS: SafeFetchLimits = { maxRedirects: 3, timeoutMs: 8_000, maxBytes: 2_000_000 };

const TEXT_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain)\b/i;

/** The headers sent to the site: a plain browser-like request without anything of the person. */
const REQUEST_HEADERS = { accept: "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5", "accept-language": "it,en;q=0.8", "user-agent": "Mozilla/5.0 (compatible; SinewRecipeReader/1.0)" };

/** Reads at most `maxBytes`; a body that stalls is cut by the deadline (the read is raced against the abort signal). */
async function readBounded(body: ReadableStream<Uint8Array> | null, maxBytes: number, signal: AbortSignal): Promise<{ readonly bytes: Uint8Array; readonly truncated: boolean }> {
  if (body === null) return { bytes: new Uint8Array(0), truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), stalled(signal)]);
    if (done) break;
    const room = maxBytes - size;
    if (value.byteLength > room) {
      chunks.push(value.subarray(0, room));
      size += room;
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { bytes, truncated };
}

function stalled(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(new Error("deadline"));
    signal.addEventListener("abort", () => reject(new Error("deadline")), { once: true });
  });
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** `null` when the name still points only to addresses seen before and all public; otherwise the problem. */
async function rebound(host: string, before: readonly string[], deps: SafeFetchDeps): Promise<"forbidden-host" | "dns-failed" | null> {
  let after: readonly string[];
  try {
    after = await deps.resolve(host);
  } catch {
    return "dns-failed";
  }
  if (after.length === 0) return "dns-failed";
  if (after.some(isForbiddenAddress)) return "forbidden-host";
  const known = new Set(before);
  return after.every((address) => known.has(address)) ? null : "forbidden-host";
}

export async function fetchPage(rawUrl: string, deps: SafeFetchDeps, limits: SafeFetchLimits = DEFAULT_LIMITS): Promise<PageResult> {
  const deadline = AbortSignal.timeout(limits.timeoutMs);
  let current = rawUrl;
  for (let hop = 0; hop <= limits.maxRedirects; hop++) {
    const checked = checkUrl(current);
    if (!checked.ok) return { ok: false, problem: hop === 0 ? checked.problem : "redirect-invalid" };
    const host = checked.url.hostname.toLowerCase().replace(/\.$/, "");
    let addresses: readonly string[];
    try {
      addresses = await deps.resolve(host);
    } catch {
      return { ok: false, problem: "dns-failed" };
    }
    if (addresses.length === 0) return { ok: false, problem: "dns-failed" };
    // One forbidden answer among the public ones is enough to refuse: the connection could land on it.
    if (addresses.some(isForbiddenAddress)) return { ok: false, problem: "forbidden-host" };

    let response: Response;
    try {
      response = await deps.fetch(checked.url.toString(), { method: "GET", redirect: "manual", signal: deadline, credentials: "omit", headers: REQUEST_HEADERS });
    } catch {
      return { ok: false, problem: deadline.aborted ? "timeout" : "network" };
    }

    // DNS rebinding (SNW-2501): fetch resolves the name again by itself, so a hostile DNS could have answered "public" above and
    // "private" to the connection. The connection's own address cannot be read or pinned from here, so the name is asked once more
    // now that the answer is in: if it points anywhere not seen before, or anywhere forbidden, the response is thrown away unread.
    // This closes the case where the answers differ between the check and the connection; a server that answers "public" to both
    // questions and "private" only to the connection is the residual risk (docs/SECURITY.md).
    const verdict = await rebound(host, addresses, deps);
    if (verdict !== null) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, problem: verdict };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (location === null || location === "") return { ok: false, problem: "redirect-invalid" };
      if (hop === limits.maxRedirects) return { ok: false, problem: "too-many-redirects" };
      try {
        current = new URL(location, checked.url).toString();
      } catch {
        return { ok: false, problem: "redirect-invalid" };
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, problem: "not-ok" };
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!TEXT_TYPES.test(contentType)) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, problem: "unsupported-content" };
    }
    try {
      const { bytes, truncated } = await readBounded(response.body, limits.maxBytes, deadline);
      return { ok: true, html: decode(bytes, contentType), finalUrl: checked.url, truncated };
    } catch {
      return { ok: false, problem: deadline.aborted ? "timeout" : "network" };
    }
  }
  return { ok: false, problem: "too-many-redirects" };
}
