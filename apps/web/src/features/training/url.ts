import { isIsoDate, type IsoDate } from "@sinew/domain";

/*
  Where the person is in the training week lives in the URL, so every sheet is a route: Back closes it, a link can be shared, and a reload
  lands in the same place. `date` is always read tolerantly: a bad value is today.
*/

export type SheetKind = "workout" | "day";

export interface Place {
  /** Any day of the week shown (and the day a «day» sheet is about). */
  readonly date: IsoDate;
  readonly sheet: SheetKind | null;
  /** The planned workout a «workout» sheet is about. */
  readonly id: string | null;
}

const SHEETS: readonly SheetKind[] = ["workout", "day"];

export function parsePlace(params: URLSearchParams, today: IsoDate): Place {
  const date = params.get("date");
  const sheet = params.get("sheet");
  return { date: date !== null && isIsoDate(date) ? date : today, sheet: SHEETS.find((s) => s === sheet) ?? null, id: params.get("id") };
}

/** The query string for a place; the defaults are left out so the plain `/training` stays short. */
export function toSearch(place: Partial<Place> & Pick<Place, "date">, today: IsoDate): string {
  const params = new URLSearchParams();
  if (place.date !== today) params.set("date", place.date);
  if (place.sheet !== undefined && place.sheet !== null) params.set("sheet", place.sheet);
  if (place.id !== undefined && place.id !== null) params.set("id", place.id);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
