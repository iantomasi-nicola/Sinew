import { createContext, useContext, type ReactNode } from "react";
import { createFetchOffClient, withOffCache, type OffClient } from "./client";

const OffClientContext = createContext<OffClient | null>(null);

/** Tests (and any future build with another source) hand the screens their own client. */
export function OffClientProvider({ client, children }: { readonly client: OffClient; readonly children: ReactNode }) {
  return <OffClientContext value={client}>{children}</OffClientContext>;
}

let session: OffClient | null = null;

/** The browser client, created on first use so its memory lasts for the whole session, not for one screen. */
function browserClient(): OffClient {
  session ??= withOffCache(createFetchOffClient({ fetch: (input, init) => globalThis.fetch(input, init) }), { now: () => Date.now() });
  return session;
}

export function useOffClient(): OffClient {
  return useContext(OffClientContext) ?? browserClient();
}
