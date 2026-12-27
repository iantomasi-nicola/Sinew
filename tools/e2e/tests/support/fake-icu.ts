import type { Page } from "@playwright/test";
import { dayAt } from "./clock";

/*
  intervals.icu for the browser tests: every request to intervals.icu is answered here from SYNTHETIC data and remembered, so
  a test can check that only GET requests went out. The key below is not valid anywhere.
*/

export const ATHLETE = "i424242";
export const KEY = "testkey-0000-synthetic";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET" };

export const day = dayAt;

const ANSWERS: Record<string, unknown> = {
  events: [
    { id: 9001, category: "WORKOUT", start_date_local: `${day(2)}T07:00:00`, type: "Run", name: "Easy run", description: "- 30m Z2", moving_time: 1800 },
    { id: 9002, category: "NOTE", start_date_local: day(3), name: "A note" },
  ],
  activities: [{ id: "i1001", start_date_local: `${day(-1)}T07:00:00`, type: "Run", name: "Morning run", moving_time: 3000, distance: 9000, calories: 600, source: "GARMIN_CONNECT" }],
  wellness: [
    { id: day(-1), steps: 9000, restingHR: 52 },
    { id: day(-2), steps: 0 },
  ],
};

export interface Seen {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
}

/** A synthetic run of `daysAgo` days ago, in the shape of intervals.icu. */
export const remoteRun = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `i${n}`, start_date_local: `${day(-n)}T07:00:00`, type: "Run", name: `Run ${n}`, moving_time: 3000, distance: 10200, ...over });

/**
 * Answers intervals.icu from SYNTHETIC data and remembers every request that reached it. `activities` says which sessions it holds at that moment
 * (a session asked for on its own and not among them is «not found»).
 */
export async function fakeIcu(page: Page, status = 200, activities?: () => readonly Record<string, unknown>[]): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.push({ method: request.method(), url: request.url(), authorization: request.headers()["authorization"] });
    const parts = new URL(request.url()).pathname.split("/");
    const endpoint = parts.at(-1) ?? "";
    if (activities !== undefined && status === 200) {
      const headers = { ...CORS, "content-type": "application/json" };
      if (endpoint === "activities") return route.fulfill({ status, headers, body: JSON.stringify(activities()) });
      if (parts.at(-2) === "activity") return route.fulfill({ status: activities().some((a) => a["id"] === endpoint) ? 200 : 404, headers, body: "{}" });
    }
    return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(status === 200 ? ANSWERS[endpoint] ?? [] : { error: "no" }) });
  });
  return seen;
}
