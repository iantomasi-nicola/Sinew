import { addDays, type IsoDate, type PlanItem, type PlannedWorkout, type RaceGoal } from "@sinew/domain";

/*
  The calendar as an iCalendar file (RFC 5545), made on the device from what is already on screen: nothing is sent anywhere. It carries only
  what is planned FROM a day on, and only titles, days, times, the sport and the distance of a race. It never carries weights, calories,
  foods, scripts, notes, heart rates or any measurement. Pure: the same input and the same `stamp` give the same text.
*/

export interface IcsInput {
  readonly workouts: readonly PlannedWorkout[];
  readonly races: readonly RaceGoal[];
  readonly plan: readonly PlanItem[];
}

export interface IcsOptions {
  readonly from: IsoDate;
  readonly include: { readonly workouts: boolean; readonly races: boolean; readonly meals: boolean };
  /** `YYYYMMDDTHHMMSSZ`, when the file is made. */
  readonly stamp: string;
  /** The title of the meals event, given the number of items (so the file speaks the language of the person). */
  readonly mealsTitle: (n: number) => string;
  readonly raceTitle: (name: string) => string;
}

export interface Ics {
  readonly text: string;
  readonly events: number;
}

const compact = (day: IsoDate): string => day.replaceAll("-", "");

/** Escapes the characters that mean something in a value (RFC 5545, 3.3.11). */
export function escapeText(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/** Folds a line to 75 octets with a CRLF and a space (RFC 5545, 3.1), never inside a multi-byte character. */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = "";
  let size = 0;
  let limit = 75;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > limit) {
      out.push(current);
      current = " ";
      size = 1;
      limit = 75;
    }
    current += char;
    size += bytes;
  }
  out.push(current);
  return out.join("\r\n");
}

function workoutEvent(w: PlannedWorkout, stamp: string): readonly string[] {
  const lines = ["BEGIN:VEVENT", `UID:workout-${w.id}@sinew.local`, `DTSTAMP:${stamp}`];
  if (w.startTime !== undefined) {
    // A floating local time: the workout happens at that hour wherever the calendar is read.
    lines.push(`DTSTART:${compact(w.day)}T${w.startTime.replace(":", "")}00`);
    lines.push(`DURATION:PT${String(Math.max(60, Math.round(w.durationSeconds ?? 3600)))}S`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${compact(w.day)}`, `DTEND;VALUE=DATE:${compact(addDays(w.day, 1))}`);
  }
  lines.push(`SUMMARY:${escapeText(w.title)}`, `CATEGORIES:${escapeText(w.sport)}`, "END:VEVENT");
  return lines;
}

function raceEvent(r: RaceGoal, stamp: string, title: (name: string) => string): readonly string[] {
  const km = Math.round(r.distanceMeters / 10) / 100;
  return ["BEGIN:VEVENT", `UID:race-${r.id}@sinew.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(r.day)}`, `DTEND;VALUE=DATE:${compact(addDays(r.day, 1))}`, `SUMMARY:${escapeText(title(r.name))}`, `DESCRIPTION:${km} km`, "END:VEVENT"];
}

function mealsEvent(day: IsoDate, n: number, stamp: string, title: (n: number) => string): readonly string[] {
  return ["BEGIN:VEVENT", `UID:meals-${day}@sinew.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(addDays(day, 1))}`, `SUMMARY:${escapeText(title(n))}`, "END:VEVENT"];
}

export function buildIcs(input: IcsInput, options: IcsOptions): Ics {
  const { from, include, stamp } = options;
  const events: (readonly string[])[] = [];
  if (include.workouts) for (const w of [...input.workouts].sort((a, b) => a.day.localeCompare(b.day) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.id.localeCompare(b.id))) if (w.day >= from) events.push(workoutEvent(w, stamp));
  if (include.races) for (const r of [...input.races].sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id))) if (r.day >= from) events.push(raceEvent(r, stamp, options.raceTitle));
  if (include.meals) {
    const perDay = new Map<IsoDate, number>();
    for (const item of input.plan) if (item.day >= from) perDay.set(item.day, (perDay.get(item.day) ?? 0) + 1);
    for (const [day, n] of [...perDay].sort(([a], [b]) => a.localeCompare(b))) events.push(mealsEvent(day, n, stamp, options.mealsTitle));
  }
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sinew//Calendar//EN", "CALSCALE:GREGORIAN", ...events.flat(), "END:VCALENDAR"];
  return { text: `${lines.map(fold).join("\r\n")}\r\n`, events: events.length };
}
