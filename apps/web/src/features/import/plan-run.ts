import { planLegacyImport, type LegacyFileError, type LegacyImportOptions, type LegacyImportPlan } from "@sinew/data";
import type { Result } from "@sinew/domain";
import type { PlanRequest } from "./plan-worker";

export type PlanResult = Result<LegacyImportPlan, LegacyFileError>;

export interface PlanRun {
  /** The plan, or `"cancelled"` when `cancel` was called first: whoever cancels may still await it. */
  readonly result: Promise<PlanResult | "cancelled">;
  cancel(): void;
}

/**
 * Plans the import in a Web Worker (a separate chunk, loaded only now) so a large file does not freeze the page and can be
 * cancelled. Without Workers (a test, an old browser) or if the worker breaks, the same importer runs on the page's thread after a
 * short pause so the busy state is painted first: one implementation of the planning either way.
 */
export function runPlan(text: string, options: LegacyImportOptions): PlanRun {
  let settle: (value: PlanResult | "cancelled") => void = () => undefined;
  const result = new Promise<PlanResult | "cancelled">((resolve) => {
    settle = resolve;
  });
  let worker: Worker | null = null;
  let done = false;
  const finish = (value: PlanResult | "cancelled"): void => {
    if (done) return;
    done = true;
    worker?.terminate();
    settle(value);
  };
  const inline = (): void => {
    setTimeout(() => finish(planLegacyImport(text, options)), 30);
  };
  if (typeof Worker === "undefined") inline();
  else {
    worker = new Worker(new URL("./plan-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<PlanResult>) => finish(event.data);
    const broken = (): void => {
      worker?.terminate();
      worker = null;
      if (!done) inline();
    };
    worker.onerror = broken;
    worker.onmessageerror = broken;
    const request: PlanRequest = { text, options };
    worker.postMessage(request);
  }
  return { result, cancel: () => finish("cancelled") };
}
