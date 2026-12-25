import { err, optimizeFill, type OptimizeError, type OptimizeInput, type OptimizeResult, type Result } from "@sinew/domain";

/** The search can fail like the domain says, or because it took too long, or because the worker itself broke. */
export type RunError = OptimizeError | "timeout" | "worker";

export interface OptimizeRun {
  readonly result: Promise<Result<OptimizeResult, RunError>>;
  /** Stops the search; `result` then never settles, so whoever cancels must not wait for it. */
  cancel(): void;
}

/** The longest a search may take: past it the answer is «too long», never a half result. */
export const OPTIMIZE_TIMEOUT_MS = 60_000;

/**
 * Runs the search in a Web Worker (a separate chunk, loaded only now). Without Workers (a test, an old browser) the same function runs on the
 * page's thread after a short pause, so the busy state can be painted first. One implementation of the search either way.
 */
export function runOptimize(input: OptimizeInput, timeoutMs: number = OPTIMIZE_TIMEOUT_MS): OptimizeRun {
  if (typeof Worker === "undefined") {
    let cancelled = false;
    const result = new Promise<Result<OptimizeResult, RunError>>((resolve) => {
      setTimeout(() => {
        if (!cancelled) resolve(optimizeFill(input));
      }, 30);
    });
    return { result, cancel: () => void (cancelled = true) };
  }
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const result = new Promise<Result<OptimizeResult, RunError>>((resolve) => {
    const finish = (value: Result<OptimizeResult, RunError>): void => {
      clearTimeout(timer);
      worker.terminate();
      resolve(value);
    };
    worker.onmessage = (event: MessageEvent<Result<OptimizeResult, OptimizeError>>) => finish(event.data);
    worker.onerror = () => finish(err("worker"));
    worker.onmessageerror = () => finish(err("worker"));
    timer = setTimeout(() => finish(err("timeout")), timeoutMs);
    worker.postMessage(input);
  });
  return {
    result,
    cancel: () => {
      clearTimeout(timer);
      worker.terminate();
    },
  };
}
