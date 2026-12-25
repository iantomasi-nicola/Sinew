import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createFetchWeatherClient, type WeatherClient } from "./client";

const WeatherClientContext = createContext<WeatherClient | null>(null);

/** Tests hand the screens their own client; the app uses the browser one. */
export function WeatherClientProvider({ client, children }: { readonly client: WeatherClient; readonly children: ReactNode }) {
  return <WeatherClientContext value={client}>{children}</WeatherClientContext>;
}

export function useWeatherClient(): WeatherClient {
  const injected = useContext(WeatherClientContext);
  return useMemo(() => injected ?? createFetchWeatherClient({ fetch: (input, init) => globalThis.fetch(input, init) }), [injected]);
}
