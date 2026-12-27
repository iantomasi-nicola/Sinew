import { isEdited, type FieldValue, type SessionField, type SyncedSession } from "@sinew/domain";
import type { Catalog } from "../../i18n/catalog";
import { fill, type Format } from "./format";
import { ICU_CORE_EN, ICU_CORE_IT, type IcuCoreKey } from "./messages-core";
import { SESSION_MESSAGES, type SessionKey } from "./session-messages";

/** The catalog of the session screens: their own texts and the few words `useFormat` says. */
export const SESSION_CATALOG: Catalog<SessionKey | IcuCoreKey> = { it: { ...ICU_CORE_IT, ...SESSION_MESSAGES.it }, en: { ...ICU_CORE_EN, ...SESSION_MESSAGES.en } };
export type SessionFormat = Format<SessionKey | IcuCoreKey>;

const two = (n: number): string => String(n).padStart(2, "0");
export const clock = (minute: number): string => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;

/** `50:00`, or `1:05:30`: to the second, because two versions may differ by less than a minute. */
function exactDuration(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`;
}

/** One value of a session as text, precise enough to tell two versions apart. */
export function valueText(format: SessionFormat, field: SessionField, value: FieldValue): string {
  if (value === null) return format.t("ss.noValue");
  if (typeof value === "string") return field === "sport" ? format.sport(value) : field === "day" ? format.day(value) : value;
  switch (field) {
    case "startMinute":
      return clock(value);
    case "durationSeconds":
      return exactDuration(value);
    case "distanceMeters":
      return `${format.number(value / 1000, 3)} ${format.t("unit.km")}`;
    case "elevationGainMeters":
      return `${format.number(value, 1)} ${format.t("unit.m")}`;
    case "avgHeartRate":
      return `${format.number(value, 1)} ${format.t("unit.bpm")}`;
    default:
      return `${format.number(value, 1)} kcal`;
  }
}

/** «Morning run», or the sport when intervals.icu gave no name. */
export const sessionTitle = (format: SessionFormat, s: SyncedSession): string => s.name ?? format.sport(s.activity.sport);

/** The line under the title: the sport (unless it is the title), when, how long, how far. It breaks between two facts, never inside one («10,2 / km»). */
export function sessionFacts(format: SessionFormat, { name, activity: a }: SyncedSession): string {
  return [
    ...(name === undefined ? [] : [format.sport(a.sport)]),
    format.day(a.day) + (a.startMinute === undefined ? "" : ` ${clock(a.startMinute)}`),
    format.duration(a.durationSeconds),
    ...(a.distanceMeters === undefined ? [] : [format.distance(a.distanceMeters)]),
  ]
    .map((fact) => fact.replaceAll(" ", "\u00a0"))
    .join(" · ");
}

/** «Removed 2 sessions…», after a refresh or an answer. */
export const tookText = (t: (key: SessionKey) => string, count: number): string => fill(t(count === 1 ? "ss.took.one" : "ss.took.other"), { count: String(count) });

/** Where a session comes from, in words; `null` for one intervals.icu never had. */
export function originKey(s: SyncedSession): SessionKey | null {
  if (s.gone === true) return "ss.origin.gone";
  if (s.activity.source !== "intervals") return null;
  return isEdited(s) ? "ss.origin.edited" : "ss.origin.intervals";
}
