import { optimizeFill, type OptimizeInput } from "@sinew/domain";

/*
  The search for proposals, away from the screen's thread: a week of meals can take seconds on a phone, and the page must stay alive (and the
  person able to cancel). It does nothing else than call the domain function with what it is sent and send the answer back.
*/
const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<OptimizeInput>) => void) | null; postMessage: (message: unknown) => void };
scope.onmessage = (event) => scope.postMessage(optimizeFill(event.data));
