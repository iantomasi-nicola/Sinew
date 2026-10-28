import { describe, expect, it } from "vitest";
import { day } from "../../test-support/kitchen";
import { parsePlace, toSearch } from "./url";

const TODAY = day("2026-11-02");

describe("place in the URL", () => {
  it("defaults to the week on a wide screen and to the day on a narrow one, on today", () => {
    expect(parsePlace(new URLSearchParams(""), TODAY, true)).toEqual({ view: "week", date: TODAY, sheet: null, slot: null, item: null });
    expect(parsePlace(new URLSearchParams(""), TODAY, false).view).toBe("day");
  });

  it("reads a bad date, view or sheet as the default, never as an error", () => {
    const place = parsePlace(new URLSearchParams("view=month&date=2026-02-30&sheet=hack"), TODAY, false);
    expect(place).toMatchObject({ view: "day", date: TODAY, sheet: null });
  });

  it("round-trips a place and leaves the defaults out", () => {
    expect(toSearch({ view: "week", date: TODAY }, TODAY, true)).toBe("");
    const search = toSearch({ view: "day", date: day("2026-11-04"), sheet: "add", slot: "lunch" }, TODAY, true);
    expect(search).toBe("?view=day&date=2026-11-04&sheet=add&slot=lunch");
    expect(parsePlace(new URLSearchParams(search), TODAY, true)).toEqual({ view: "day", date: "2026-11-04", sheet: "add", slot: "lunch", item: null });
  });
});
