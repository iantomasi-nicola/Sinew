import { describe, expect, it } from "vitest";
import { currentPage, DESTINATIONS } from "./destinations";

const food = DESTINATIONS.find((d) => d.id === "food")!;

describe("currentPage", () => {
  it("lights the tab of the page itself, and of the records under it", () => {
    expect(currentPage("/meals", food.pages)?.to).toBe("/meals");
    expect(currentPage("/pantry/abc", food.pages)?.to).toBe("/pantry");
  });

  it("lights no tab for a nutrition screen opened from More: «Piano» is not where the person is (SNW-3703)", () => {
    for (const path of ["/meals/spending", "/meals/micros", "/meals/fueling", "/meals/optimize", "/meals/supplements", "/meals/reminders"]) {
      expect(currentPage(path, food.pages), path).toBeNull();
    }
  });

  it("keeps the log tab for the exercise pages that belong to it", () => {
    const train = DESTINATIONS.find((d) => d.id === "train")!;
    expect(currentPage("/training/exercises/squat", train.pages)?.to).toBe("/training/log");
    expect(currentPage("/training/log/session/1", train.pages)?.to).toBe("/training/log");
  });
});
