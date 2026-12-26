import { describe, expect, it } from "vitest";
import { day } from "../../test-support/kitchen";
import { parsePlace, toSearch } from "./url";

const TODAY = day("2026-11-02");

describe("place in the URL", () => {
  it("defaults to the week on a wide screen and to the day on a narrow one, on today", () => {
    expect(parsePlace(new URLSearchParams(""), TODAY, true)).toEqual({ view: "week", date: TODAY, sheet: null, slot: null, item: null, pick: null, template: null, library: false, detail: false, fillFrom: "habits", seed: 1 });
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
    expect(toSearch({ view: "week", date: TODAY, library: true, pick: "food:x" }, TODAY, true)).toBe("?pick=food%3Ax&library=1");
    expect(toSearch({ view: "week", date: TODAY, sheet: "fill", fillFrom: "limits" }, TODAY, true)).toBe("?sheet=fill&from=limits");
    expect(parsePlace(new URLSearchParams("sheet=fill&from=limits"), TODAY, true).fillFrom).toBe("limits");
    expect(parsePlace(new URLSearchParams("sheet=fill&from=nope"), TODAY, true).fillFrom).toBe("habits");
    expect(toSearch({ view: "week", date: TODAY, sheet: "template", template: "abc" }, TODAY, true)).toBe("?sheet=template&template=abc");
    expect(parsePlace(new URLSearchParams("sheet=keys"), TODAY, true).sheet).toBe("keys");
    expect(parsePlace(new URLSearchParams(search), TODAY, true)).toEqual({ view: "day", date: "2026-11-04", sheet: "add", slot: "lunch", item: null, pick: null, template: null, library: false, detail: false, fillFrom: "habits", seed: 1 });
  });

  it("numbers the proposals of the filling in the URL: the first is not written, a bad number is the first", () => {
    expect(toSearch({ view: "week", date: TODAY, sheet: "fill", fillFrom: "limits", seed: 1 }, TODAY, true)).toBe("?sheet=fill&from=limits");
    expect(toSearch({ view: "week", date: TODAY, sheet: "fill", fillFrom: "limits", seed: 3 }, TODAY, true)).toBe("?sheet=fill&from=limits&seed=3");
    expect(parsePlace(new URLSearchParams("sheet=fill&from=limits&seed=3"), TODAY, true).seed).toBe(3);
    for (const bad of ["0", "-2", "1.5", "abc", "99999999", ""]) expect(parsePlace(new URLSearchParams(`seed=${bad}`), TODAY, true).seed).toBe(1);
    expect(parsePlace(new URLSearchParams("sheet=shares"), TODAY, true).sheet).toBe("shares");
    expect(parsePlace(new URLSearchParams("sheet=swap&item=abc"), TODAY, true)).toMatchObject({ sheet: "swap", item: "abc" });
  });
});
