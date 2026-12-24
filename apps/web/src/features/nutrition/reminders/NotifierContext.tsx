import { createContext, useContext, type ReactNode } from "react";
import { browserNotifier, type Notifier } from "./notify";

const NotifierContext = createContext<Notifier>(browserNotifier);

/** Tests hand the screen their own notifier; the app uses the browser's. */
export function NotifierProvider({ notifier, children }: { readonly notifier: Notifier; readonly children: ReactNode }) {
  return <NotifierContext value={notifier}>{children}</NotifierContext>;
}
export const useNotifier = (): Notifier => useContext(NotifierContext);
