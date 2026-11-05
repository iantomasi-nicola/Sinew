import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { AppRuntime } from "../../../data/types";
import { createFdcClient, type ReferenceClient } from "./usda";

const ReferenceClientContext = createContext<ReferenceClient | null>(null);

/** Tests hand the screens their own client; the app uses the browser's. */
export function ReferenceClientProvider({ client, children }: { readonly client: ReferenceClient; readonly children: ReactNode }) {
  return <ReferenceClientContext value={client}>{children}</ReferenceClientContext>;
}

/** The reference database client of the screens: the one handed over, or the browser's, which reads the key from the device secrets of the runtime. */
export function useReferenceClient(runtime: AppRuntime): ReferenceClient {
  const injected = useContext(ReferenceClientContext);
  return useMemo(() => injected ?? createFdcClient({ fetch: (input, init) => globalThis.fetch(input, init), readSecrets: () => runtime.data.store.secrets() }), [injected, runtime]);
}
