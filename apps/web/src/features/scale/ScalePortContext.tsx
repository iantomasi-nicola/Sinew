import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createWebBluetoothPort, type ScalePort } from "./ble";

const ScalePortContext = createContext<ScalePort | null>(null);

/** Tests hand the screen their own port (a fake that plays synthetic packets); the app uses the browser one. */
export function ScalePortProvider({ port, children }: { readonly port: ScalePort; readonly children: ReactNode }) {
  return <ScalePortContext value={port}>{children}</ScalePortContext>;
}

export function useScalePort(): ScalePort {
  const injected = useContext(ScalePortContext);
  return useMemo(() => injected ?? createWebBluetoothPort(), [injected]);
}
