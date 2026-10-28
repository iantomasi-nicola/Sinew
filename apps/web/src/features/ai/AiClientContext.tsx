import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { AppRuntime } from "../../data/types";
import { createFetchAiClient, type AiClient } from "./client";

const AiClientContext = createContext<AiClient | null>(null);

/** Tests (and any future build with another provider) hand the screens their own client. */
export function AiClientProvider({ client, children }: { readonly client: AiClient; readonly children: ReactNode }) {
  return <AiClientContext value={client}>{children}</AiClientContext>;
}

/** The AI client of the screens: the one handed over, or the browser's, which reads the keys from the device secrets of the runtime. */
export function useAiClient(runtime: AppRuntime): AiClient {
  const injected = useContext(AiClientContext);
  return useMemo(() => injected ?? createFetchAiClient({ fetch: (input, init) => globalThis.fetch(input, init), readSecrets: () => runtime.data.store.secrets() }), [injected, runtime]);
}
