import type { IcuRead } from "./client";
import { ICU_API } from "./client";
import { saveCredentials } from "./credentials";
import type { TestRuntime } from "../../test-support/runtime";

/** SYNTHETIC credentials. They are not, and never were, valid anywhere. */
export const FAKE_ATHLETE = "i424242";
export const FAKE_KEY = "testkey-0000-synthetic";

/** 28 Oct 2026, noon: the days below are relative to it. */
export const NOW = new Date(2026, 9, 28, 12, 0, 0).getTime();

export async function connect(test: TestRuntime): Promise<void> {
  await saveCredentials(test.store, { athleteId: FAKE_ATHLETE, apiKey: FAKE_KEY });
}

/** Synthetic answers in the shape intervals.icu uses; one of each kind of trouble (a note, a broken item). */
export function answers(overrides: Partial<Record<keyof IcuRead, unknown>> = {}): IcuRead {
  return {
    events: [
      { id: 9001, category: "WORKOUT", start_date_local: "2026-10-30T07:00:00", type: "Run", name: "Easy run", description: "- 30m Z2", moving_time: 1800 },
      { id: 9002, category: "NOTE", start_date_local: "2026-10-31", name: "Rest day note" },
      { id: null, category: "WORKOUT", start_date_local: "2026-11-02" },
    ],
    activities: [
      { id: "i1001", start_date_local: "2026-10-27T07:00:00", type: "Run", name: "Morning run", moving_time: 3000, distance: 9000, calories: 600, source: "GARMIN_CONNECT", external_id: null },
      { id: "i1002", start_date_local: "2026-10-26T18:30:00", type: "WeightTraining", name: "Gym", moving_time: 3600, external_id: "5e55f00d-0000-4000-8000-000000000001" },
    ],
    wellness: [
      { id: "2026-10-27", weight: 70.5, steps: 9000 },
      { id: "2026-10-26", steps: 0, restingHR: 52 },
    ],
    ...overrides,
  };
}

export interface FakeCall {
  readonly url: URL;
  readonly init: RequestInit | undefined;
}

/** A fetch that answers from `read` by endpoint and records every call; no network. */
export function fakeFetch(read: () => IcuRead | Response | Error): { readonly fetch: typeof fetch; readonly calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const answer = read();
    if (answer instanceof Error) throw answer;
    if (answer instanceof Response) return answer;
    const endpoint = url.pathname.split("/").at(-1) as keyof IcuRead;
    return new Response(JSON.stringify(answer[endpoint]), { status: 200 });
  }) as typeof fetch;
  return { fetch: fetchFake, calls };
}

export const BASE = ICU_API;
