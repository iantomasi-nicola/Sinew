import { isIsoDate, type IsoDate } from "@sinew/domain";

/** The calendar day of an instant in the person's own time zone. */
export function todayIso(nowMs: number): IsoDate {
  const d = new Date(nowMs);
  const text = `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!isIsoDate(text)) throw new Error(`not a calendar day: ${text}`);
  return text;
}
