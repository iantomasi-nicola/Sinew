import { err, ok, type IsoDate, type Result } from "@sinew/domain";
import { MEGABYTE, readTextUpTo } from "../../net/read-text";
import type { IcuCredentials } from "./credentials";

/*
  intervals.icu from the browser. `IcuClient` is the port the screens depend on: tests hand it a fake and never touch the
  network. `createFetchIcuClient` is the real one. The READS (`read`, `check`, `streams`, `exists`, `event`) only ever send GET. There is
  exactly ONE way to write, `sendEvent` (create or update a planned workout), and it is only called from the «Send to
  intervals.icu» screen after the person has seen what will be sent and tapped the confirm button. The key goes in the
  Authorization header (never in an address), every failure becomes one of the readable kinds of `IcuFetchError`, the text a
  server returns for an error is never read or shown, and nothing is logged.
  Endpoints and field names were checked against the public OpenAPI description (intervals.icu/api/v1/docs, 24/12/2026):
  GET /athlete/{id}/{events,activities,wellness}, GET /activity/{id}, GET /activity/{id}/streams{ext}, GET|PUT /athlete/{id}/events/{eventId},
  POST /athlete/{id}/events. They were NOT exercised against the live service (see docs/SECURITY.md).
*/

export const ICU_API = "https://intervals.icu/api/v1";

export type IcuFetchErrorKind = "auth" | "not-found" | "rate-limited" | "server" | "http" | "network" | "timeout" | "aborted" | "invalid-json";
export type IcuFetchError = Readonly<{ kind: IcuFetchErrorKind }>;

export type IcuRange = Readonly<{ oldest: IsoDate; newest: IsoDate }>;

/** The three answers exactly as they arrived: the data layer's Zod schemas are the door they pass next. */
export type IcuRead = Readonly<{ events: unknown; activities: unknown; wellness: unknown }>;

/** A planned workout to create on intervals.icu, or one to update with ONLY the fields that changed (bodies are built by the domain). */
export type IcuSend =
  | Readonly<{ kind: "create"; body: Readonly<Record<string, unknown>> }>
  | Readonly<{ kind: "update"; eventId: string; body: Readonly<Record<string, unknown>> }>;

/** The streams a session screen asks for. `latlng` (the route) is only drawn on the device (no map service) and never stored. */
export const STREAM_TYPES = ["time", "distance", "heartrate", "velocity_smooth", "altitude", "cadence", "watts", "latlng"] as const;

export interface IcuClient {
  /** The planned workouts of `events`, the activities and the wellness days of `past`. All or nothing: one failure fails the read. */
  read(credentials: IcuCredentials, ranges: Readonly<{ events: IcuRange; past: IcuRange }>, signal?: AbortSignal): Promise<Result<IcuRead, IcuFetchError>>;
  /** Asks for one day of wellness, only to learn whether the id and the key are accepted. */
  check(credentials: IcuCredentials, day: IsoDate, signal?: AbortSignal): Promise<Result<void, IcuFetchError>>;
  /** The second-by-second streams of one activity (read only), exactly as they arrived. */
  streams(credentials: IcuCredentials, activityId: string, signal?: AbortSignal): Promise<Result<unknown, IcuFetchError>>;
  /** One planned event as it is on intervals.icu now (read only): the base the domain diffs a local edit against. */
  event(credentials: IcuCredentials, eventId: string, signal?: AbortSignal): Promise<Result<unknown, IcuFetchError>>;
  /** Whether one activity is still there: `false` only for a clear «not found» (read only). */
  exists(credentials: IcuCredentials, activityId: string, signal?: AbortSignal): Promise<Result<boolean, IcuFetchError>>;
  /** THE write: used only after an explicit confirmation. Answers with the event as intervals.icu stored it. */
  sendEvent(credentials: IcuCredentials, send: IcuSend, signal?: AbortSignal): Promise<Result<unknown, IcuFetchError>>;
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

  async function request(
    credentials: IcuCredentials,
    target: Readonly<{ method: "GET" | "POST" | "PUT"; path: string; query?: Readonly<Record<string, string>>; body?: unknown }>,
    outer: AbortSignal | undefined,
  ): Promise<Result<unknown, IcuFetchError>> {
    const wasStopped = (): boolean => outer?.aborted === true;
    if (wasStopped()) return fail("aborted");
    const search = new URLSearchParams(target.query ?? {}).toString();
    const url = `${ICU_API}/${target.path}${search === "" ? "" : `?${search}`}`;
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
        method: target.method,
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          Authorization: `Basic ${btoa(`API_KEY:${credentials.apiKey}`)}`,
          ...(target.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(target.body === undefined ? {} : { body: JSON.stringify(target.body) }),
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

  const athletePath = (credentials: IcuCredentials, rest: string): string => `athlete/${encodeURIComponent(credentials.athleteId)}/${rest}`;
  const get = (credentials: IcuCredentials, rest: string, query: Readonly<Record<string, string>>, outer: AbortSignal | undefined) =>
    request(credentials, { method: "GET", path: athletePath(credentials, rest), query }, outer);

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
    async streams(credentials, activityId, signal) {
      return request(credentials, { method: "GET", path: `activity/${encodeURIComponent(activityId)}/streams.json`, query: { types: STREAM_TYPES.join(",") } }, signal);
    },
    async exists(credentials, activityId, signal) {
      const answer = await request(credentials, { method: "GET", path: `activity/${encodeURIComponent(activityId)}` }, signal);
      if (answer.ok) return ok(true);
      return answer.error.kind === "not-found" ? ok(false) : answer;
    },
    async event(credentials, eventId, signal) {
      return request(credentials, { method: "GET", path: athletePath(credentials, `events/${encodeURIComponent(eventId)}`) }, signal);
    },
    async sendEvent(credentials, send, signal) {
      return send.kind === "create"
        ? request(credentials, { method: "POST", path: athletePath(credentials, "events"), body: send.body }, signal)
        : request(credentials, { method: "PUT", path: athletePath(credentials, `events/${encodeURIComponent(send.eventId)}`), body: send.body }, signal);
    },
  };
}
