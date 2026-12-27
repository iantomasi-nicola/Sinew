import { matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";
import { routes } from "../routes";
import { SHORTCUTS } from "./shortcuts";

describe("icon shortcuts", () => {
  it("are the daily actions, each pointing at its own screen (the supplements of today last: some launchers show four)", () => {
    expect(SHORTCUTS.map((s) => s.url)).toEqual(["/checkin", "/foods/photo", "/meals", "/shopping", "/checkin/supplements"]);
  });

  it("lead to a real route, never to the «page not found» catch-all", () => {
    for (const shortcut of SHORTCUTS) {
      const matches = matchRoutes(routes, shortcut.url);
      expect(matches, shortcut.url).not.toBeNull();
      expect(matches?.at(-1)?.route.path, shortcut.url).not.toBe("*");
    }
  });

  it("have names a launcher can show (short names of up to 12 characters) and an icon", () => {
    for (const shortcut of SHORTCUTS) {
      expect(shortcut.name.trim()).not.toBe("");
      expect(shortcut.short_name.length).toBeLessThanOrEqual(12);
      expect(shortcut.icons.length).toBeGreaterThan(0);
    }
  });
});
