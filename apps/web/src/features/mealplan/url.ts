import { isIsoDate, type IsoDate } from "@sinew/domain";

/*
  Where the person is in the Meal Plan lives in the URL, so every view and every sheet is a route: Back closes a sheet, a link
  can be shared, and a reload lands in the same place. `view` and `date` are always read tolerantly: a bad value is the default.
*/

export type ViewKind = "day" | "week";
export type SheetKind = "add" | "item" | "day" | "targets" | "fill" | "other" | "eat" | "templates" | "template" | "keys";

export interface Place {
  readonly view: ViewKind;
  readonly date: IsoDate;
  readonly sheet: SheetKind | null;
  /** The meal an «add» sheet is for. */
  readonly slot: string | null;
  /** The plan item an «item» sheet edits. */
  readonly item: string | null;
  /** A food or recipe of the library chosen for an «add» sheet (`food:<id>` / `recipe:<id>`). */
  readonly pick: string | null;
  /** The week template a «template» sheet is about. */
  readonly template: string | null;
  /** Whether the library is open beside the week. */
  readonly library: boolean;
  /** What a «fill» sheet fills from: the habits (default) or the day's limits. */
  readonly fillFrom: FillFrom;
}

export type FillFrom = "habits" | "limits";

const SHEETS: readonly SheetKind[] = ["add", "item", "day", "targets", "fill", "other", "eat", "templates", "template", "keys"];

/** `wide` is the default view when none is chosen: the week on a desktop, one day on a phone or tablet. */
export function parsePlace(params: URLSearchParams, today: IsoDate, wide: boolean): Place {
  const view = params.get("view");
  const date = params.get("date");
  const sheet = params.get("sheet");
  return {
    view: view === "day" || view === "week" ? view : wide ? "week" : "day",
    date: date !== null && isIsoDate(date) ? date : today,
    sheet: SHEETS.find((s) => s === sheet) ?? null,
    slot: params.get("slot"),
    item: params.get("item"),
    pick: params.get("pick"),
    template: params.get("template"),
    library: params.get("library") === "1",
    fillFrom: params.get("from") === "limits" ? "limits" : "habits",
  };
}

/** The query string for a place; the defaults are left out so the plain `/meals` stays short. */
export function toSearch(place: Partial<Place> & Pick<Place, "view" | "date">, today: IsoDate, wide: boolean): string {
  const params = new URLSearchParams();
  if (place.view !== (wide ? "week" : "day")) params.set("view", place.view);
  if (place.date !== today) params.set("date", place.date);
  if (place.sheet !== undefined && place.sheet !== null) params.set("sheet", place.sheet);
  if (place.slot !== undefined && place.slot !== null) params.set("slot", place.slot);
  if (place.item !== undefined && place.item !== null) params.set("item", place.item);
  if (place.pick !== undefined && place.pick !== null) params.set("pick", place.pick);
  if (place.template !== undefined && place.template !== null) params.set("template", place.template);
  if (place.library === true) params.set("library", "1");
  if (place.fillFrom === "limits") params.set("from", "limits");
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
