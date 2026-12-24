import type { RepeatingReminder } from "@sinew/domain";
import { escapeText, fold } from "../../calendar/ics";

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/**
 * The reminders as repeating events with an alarm at their time (RFC 5545), in floating local time: 07:30 is 07:30 wherever the phone is.
 * The UID comes from what the event is, so importing the same file twice does not double it.
 */
export function reminderIcs(reminders: readonly RepeatingReminder[], options: { readonly stamp: string; readonly title: (r: RepeatingReminder) => string }): string {
  const events = reminders.flatMap((r) => {
    const days = r.days.map((d) => WEEKDAYS[d]).filter((d) => d !== undefined);
    return [
      "BEGIN:VEVENT",
      `UID:reminder-${r.kind}-${r.clock.replace(":", "")}-${days.length === 0 ? (r.everyDays === undefined ? "daily" : `every${r.everyDays}d`) : days.join("")}-${r.since}@sinew.local`,
      `DTSTAMP:${options.stamp}`,
      `DTSTART:${r.since.replaceAll("-", "")}T${r.clock.replace(":", "")}00`,
      "DURATION:PT5M",
      days.length === 0 ? `RRULE:FREQ=DAILY${r.everyDays === undefined ? "" : `;INTERVAL=${r.everyDays}`}` : `RRULE:FREQ=WEEKLY;BYDAY=${days.join(",")}`,
      `SUMMARY:${escapeText(options.title(r))}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(options.title(r))}`,
      "TRIGGER:PT0S",
      "END:VALARM",
      "END:VEVENT",
    ];
  });
  return `${["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sinew//Reminders//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].map(fold).join("\r\n")}\r\n`;
}
