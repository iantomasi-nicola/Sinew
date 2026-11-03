import type { Page } from "@playwright/test";

/*
  intervals.icu for the browser tests: every request to intervals.icu is answered here from SYNTHETIC data and remembered, so
  a test can check that only GET requests went out. The key below is not valid anywhere.
*/

export const ATHLETE = "i424242";
export const KEY = "testkey-0000-synthetic";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET" };

export function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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

/** Answers intervals.icu from SYNTHETIC data and remembers every request that reached it. */
export async function fakeIcu(page: Page, status = 200): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.push({ method: request.method(), url: request.url(), authorization: request.headers()["authorization"] });
    const endpoint = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(status === 200 ? ANSWERS[endpoint] ?? [] : { error: "no" }) });
  });
  return seen;
}
