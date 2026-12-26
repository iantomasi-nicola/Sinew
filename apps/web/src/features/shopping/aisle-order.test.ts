import { AISLES } from "@sinew/domain";
import { afterEach, describe, expect, it } from "vitest";
import { loadAisleOrder, moveAisle, normalizeOrder, saveAisleOrder } from "./aisle-order";

afterEach(() => localStorage.clear());

describe("the order of the aisles (SNW-843)", () => {
  it("is the fixed supermarket order until the person changes it", () => {
    expect(loadAisleOrder()).toEqual(AISLES);
  });

  it("moves one aisle up or down by one place and stops at the ends", () => {
    expect(moveAisle(AISLES, "dairy", -1).slice(0, 4)).toEqual(["produce", "meat", "dairy", "fish"]);
    expect(moveAisle(AISLES, "produce", -1)).toEqual(AISLES);
    expect(moveAisle(AISLES, "other", 1)).toEqual(AISLES);
    expect(moveAisle(AISLES, "produce", 1).slice(0, 2)).toEqual(["meat", "produce"]);
  });

  it("is kept, and read back by every screen", () => {
    const order = moveAisle(moveAisle(moveAisle(AISLES, "drinks", -1), "drinks", -1), "drinks", -1);
    saveAisleOrder(order);
    expect(loadAisleOrder()).toEqual(order);
  });

  it("drops what is not an aisle and puts back the aisles that are missing, so a stale or damaged value never hides a row", () => {
    expect(normalizeOrder(["dairy", "nope", "dairy", "meat"])).toEqual(["dairy", "meat", ...AISLES.filter((a) => a !== "dairy" && a !== "meat")]);
    localStorage.setItem("sinew.shopping.aisleOrder", "{not json");
    expect(loadAisleOrder()).toEqual(AISLES);
    localStorage.setItem("sinew.shopping.aisleOrder", JSON.stringify([1, 2]));
    expect(loadAisleOrder()).toEqual(AISLES);
  });
});
