import { planLegacyImport, type LegacyImportOptions } from "@sinew/data";

/*
  The reading and planning of a backup file, away from the screen's thread: a two-year file takes seconds on a phone, and the page
  must stay alive (and the person able to cancel). It does nothing else than call the importer with what it is sent and send the plan back.
*/
const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<PlanRequest>) => void) | null; postMessage: (message: unknown) => void };

export interface PlanRequest {
  readonly text: string;
  readonly options: LegacyImportOptions;
}

scope.onmessage = (event) => scope.postMessage(planLegacyImport(event.data.text, event.data.options));
