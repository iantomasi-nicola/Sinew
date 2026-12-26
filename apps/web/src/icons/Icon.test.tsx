import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Icon, type IconName } from "./Icon";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The names of the set, read from the source: the test follows the set instead of listing it twice. */
const NAMES = [...readFileSync(join(import.meta.dirname, "Icon.tsx"), "utf8").matchAll(/^ {2}([a-z]+): "/gm)].map((m) => m[1] as IconName);

describe("Icon", () => {
  it("has the glyphs the screens ask for", () => {
    for (const name of ["swap", "clear", "copy", "week", "supplement", "flag", "scale", "refresh", "up", "down", "unknown", "pending"] as const) expect(NAMES).toContain(name);
    expect(NAMES.length).toBeGreaterThan(30);
  });

  it("draws every glyph as one path on the 24 grid, round, with the same stroke", () => {
    for (const name of NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("viewBox"), name).toBe("0 0 24 24");
      expect(svg?.querySelectorAll("path"), name).toHaveLength(1);
      expect(svg?.getAttribute("stroke-width"), name).toBe("1.75");
      expect(svg?.getAttribute("stroke-linecap"), name).toBe("round");
      unmount();
    }
  });

  it("keeps the visual weight when it is drawn smaller", () => {
    const { container } = render(<Icon name="check" size={16} />);
    expect(Number(container.querySelector("svg")?.getAttribute("stroke-width")) * (16 / 24)).toBeCloseTo(1.75);
  });
});
