import type { AppRuntime } from "../data/types";
import { AI_PROVIDER_INFO, AI_PROVIDERS } from "../features/ai/services";

/*
  The page can reach the host of an AI service only while the person has a key for it. The security header is one static file, the same for
  everybody, so it has to list that host; this narrows it for this page: a second policy, in a `<meta>`, with the same hosts minus those of
  the services without a key. A browser applies every policy it is given, so a second one can only take away. It cannot be taken back
  either: after a key is saved the page starts again, and this time nothing closes the host.
*/

const MARK = "data-ai-hosts";

/** `sources` without the hosts of the AI services that have no key, or `null` when there is nothing to close. */
export function narrowedSources(sources: readonly string[], secrets: Readonly<Record<string, string>>): readonly string[] | null {
  const closed = new Set(AI_PROVIDERS.filter((p) => (secrets[AI_PROVIDER_INFO[p].secret] ?? "").trim() === "").map((p) => new URL(AI_PROVIDER_INFO[p].host).origin));
  const open = sources.filter((source) => !closed.has(source));
  return open.length === sources.length ? null : open;
}

export function closeHosts(document: Document, sources: readonly string[], secrets: Readonly<Record<string, string>>): void {
  const open = narrowedSources(sources, secrets);
  if (open === null || aiHostsClosed(document)) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = `connect-src ${open.join(" ")}`;
  meta.setAttribute(MARK, "closed");
  document.head.append(meta);
}

/** Whether this page has closed the host of an AI service: a key saved now works only after the page starts again. */
export const aiHostsClosed = (document: Document): boolean => document.head.querySelector(`meta[${MARK}]`) !== null;

/** Only a build has the list (and the header it comes from): the development server and the tests have neither. */
const builtSources = (): readonly string[] => (typeof __SINEW_CONNECT__ === "undefined" || !import.meta.env.PROD ? [] : __SINEW_CONNECT__);

/** At the start and after a key is deleted. A device whose keys cannot be read has none to use. */
export async function guardAiHosts(runtime: AppRuntime): Promise<void> {
  const secrets = await runtime.data.store.secrets().catch(() => ({}));
  closeHosts(document, builtSources(), secrets);
}
