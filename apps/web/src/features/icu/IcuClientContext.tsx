import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createFetchIcuClient, type IcuClient } from "./client";

const IcuClientContext = createContext<IcuClient | null>(null);

/** Tests hand the screens their own client; the app uses the browser one. */
export function IcuClientProvider({ client, children }: { readonly client: IcuClient; readonly children: ReactNode }) {
  return <IcuClientContext value={client}>{children}</IcuClientContext>;
}

export function useIcuClient(): IcuClient {
  const injected = useContext(IcuClientContext);
  return useMemo(() => injected ?? createFetchIcuClient({ fetch: (input, init) => globalThis.fetch(input, init) }), [injected]);
}
