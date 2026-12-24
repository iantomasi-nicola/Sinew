import { err, ok, type IsoDate, type Result } from "@sinew/domain";
import { MEGABYTE, readTextUpTo } from "../../net/read-text";
import type { IcuCredentials } from "./credentials";

/*
  intervals.icu from the browser, READ ONLY. `IcuClient` is the port the sync depends on: tests hand it a fake and never
  touch the network. `createFetchIcuClient` is the real one: it only ever sends GET (there is no code path that writes to
  intervals.icu), puts the key in the Authorization header (never in an address), and turns every failure into one of the
  readable kinds of `IcuFetchError`. The text a server returns for an error is never read or shown, and nothing is logged.
  Field names and endpoints are those of the old app (`icu-direct.js`); they were not checked against the official
  documentation in this session (see docs/claims/r9-icu-read.md).
*/

export const ICU_API = "https://intervals.icu/api/v1";

export type IcuFetchErrorKind = "auth" | "not-found" | "rate-limited" | "server" | "http" | "network" | "timeout" | "aborted" | "invalid-json";
export type IcuFetchError = Readonly<{ kind: IcuFetchErrorKind }>;

export type IcuRange = Readonly<{ oldest: IsoDate; newest: IsoDate }>;

/** The three answers exactly as they arrived: the data layer's Zod schemas are the door they pass next. */
export type IcuRead = Readonly<{ events: unknown; activities: unknown; wellness: unknown }>;

export interface IcuClient {
  /** The planned workouts of `events`, the activities and the wellness days of `past`. All or nothing: one failure fails the read. */
  read(credentials: IcuCredentials, ranges: Readonly<{ events: IcuRange; past: IcuRange }>, signal?: AbortSignal): Promise<Result<IcuRead, IcuFetchError>>;
  /** Asks for one day of wellness, only to learn whether the id and the key are accepted. */
  check(credentials: IcuCredentials, day: IsoDate, signal?: AbortSignal): Promise<Result<void, IcuFetchError>>;
}

export interface FetchIcuDeps {
  readonly fetch: typeof fetch;
  readonly timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;
/** Months of activities and wellness days are a few megabytes. */
const MAX_ANSWER_BYTES = 32 * MEGABYTE;

const fail = (kind: IcuFetchErrorKind): Result<never, IcuFetchError> => err({ kind });

function statusKind(status: number): IcuFetchErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not-found";
  if (status === 429) return "rate-limited";
  return status >= 500 ? "server" : "http";
}

export function createFetchIcuClient(deps: FetchIcuDeps): IcuClient {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function get(credentials: IcuCredentials, path: string, query: Readonly<Record<string, string>>, outer: AbortSignal | undefined): Promise<Result<unknown, IcuFetchError>> {
    const wasStopped = (): boolean => outer?.aborted === true;
    if (wasStopped()) return fail("aborted");
    const url = `${ICU_API}/athlete/${encodeURIComponent(credentials.athleteId)}/${path}?${new URLSearchParams(query).toString()}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const stop = (): void => controller.abort();
    outer?.addEventListener("abort", stop, { once: true });
    try {
      const response = await deps.fetch(url, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
        headers: { Accept: "application/json", Authorization: `Basic ${btoa(`API_KEY:${credentials.apiKey}`)}` },
      });
      if (!response.ok) return fail(statusKind(response.status));
      const text = await readTextUpTo(response, MAX_ANSWER_BYTES);
      if (text === null) return fail("invalid-json");
      try {
        return ok(JSON.parse(text) as unknown);
      } catch {
        return fail("invalid-json");
      }
    } catch {
      if (wasStopped()) return fail("aborted");
      return fail(timedOut ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", stop);
    }
  }

  return {
    async read(credentials, ranges, signal) {
      const [events, activities, wellness] = await Promise.all([
        get(credentials, "events", { oldest: ranges.events.oldest, newest: ranges.events.newest, category: "WORKOUT" }, signal),
        get(credentials, "activities", { oldest: ranges.past.oldest, newest: ranges.past.newest }, signal),
        get(credentials, "wellness", { oldest: ranges.past.oldest, newest: ranges.past.newest }, signal),
      ]);
      if (!events.ok) return events;
      if (!activities.ok) return activities;
      if (!wellness.ok) return wellness;
      return ok({ events: events.value, activities: activities.value, wellness: wellness.value });
    },
    async check(credentials, day, signal) {
      const answer = await get(credentials, "wellness", { oldest: day, newest: day }, signal);
      return answer.ok ? ok(undefined) : answer;
    },
  };
}
