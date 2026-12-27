import type { LegacyApplyError, LegacyApplySummary, LegacyFileError, LegacyImportPlan, LegacyUndoSummary } from "@sinew/data";
import { createContext, useContext } from "react";
import type { AppRuntime } from "../../data/types";
import type { PhotoOutcome } from "./photos";

export type WeightChoice = "quarantine" | "manual";

/** The file in memory only for this visit: it is never stored, so a reload starts again at the first step. */
export interface Source {
  readonly name: string;
  readonly size: number;
  readonly text: string;
}

export type Check =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly summary: LegacyApplySummary }
  | { readonly status: "failed" };

export type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly done: number; readonly total: number; readonly stage: "records" | "photos"; readonly stopping: boolean }
  | { readonly kind: "done"; readonly summary: LegacyApplySummary; readonly photos: PhotoOutcome | null; readonly interrupted: boolean; readonly at: Date }
  | { readonly kind: "failed"; readonly error: LegacyApplyError };

/** Taking the import back: only offered after something was written in this visit (the state before is kept in memory until the page is left). */
export type UndoState =
  | { readonly status: "unavailable" }
  | { readonly status: "available" }
  | { readonly status: "running" }
  | { readonly status: "done"; readonly summary: LegacyUndoSummary }
  | { readonly status: "failed"; readonly reason: string };

export type ChooseProblem = { readonly kind: "unreadable" } | { readonly kind: "file"; readonly error: LegacyFileError };

export interface Flow {
  readonly runtime: AppRuntime;
  readonly source: Source | null;
  readonly plan: LegacyImportPlan | null;
  readonly reading: boolean;
  readonly problem: ChooseProblem | null;
  readonly weights: WeightChoice;
  /** The daily target taken from the old settings: `week`, `type:<id>` or `none`. Shown and chosen in the preview, never taken in silence. */
  readonly targets: string;
  /** Percent above Engine's point value that becomes the maximum of the chosen target (0 = the point value). Shown and editable in the preview. */
  readonly tolerance: number;
  /** What an import would do against the data on this device (a dry run). */
  readonly check: Check;
  readonly phase: Phase;
  readonly undo: UndoState;
  choose(file: File | undefined): Promise<boolean>;
  setWeights(choice: WeightChoice): void;
  setTargets(choice: string): void;
  setTolerance(percent: number): void;
  /** Stops the reading of the file that is being planned. */
  cancelReading(): void;
  /** Reads again what the device holds (after a failed check), without choosing the file again. */
  recheck(): void;
  start(): void;
  /** Stops after the piece being written; what is written stays and running again completes the rest. */
  stop(): void;
  /** Puts the device back as it was before this import started (records written, changed or deleted, and the quarantine). */
  undoImport(): void;
  reset(): void;
}

export const FlowContext = createContext<Flow | null>(null);

export function useFlow(): Flow {
  const flow = useContext(FlowContext);
  if (flow === null) throw new Error("useFlow outside the import flow");
  return flow;
}
