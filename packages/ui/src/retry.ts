import { createContext } from "react";

export interface Retry {
  readonly label: string;
  readonly onRetry: () => void;
}

export const RetryContext = createContext<Retry | null>(null);

/**
 * Where a failed read can be tried again (the shell remounts the screen): an `ErrorState` marked `retry` inside gets the button.
 * Its own entry point (`@sinew/ui/retry`): the shell is in the first download and must not drag the whole component index with it.
 */
export const RetryProvider = RetryContext.Provider;
