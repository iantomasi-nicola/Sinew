import { describe, expect, it } from "vitest";
import { newFoodHref, readBack, withPick } from "./back";

describe("the way back to the shopping list", () => {
  it("round-trips the list's address through the editor's query", () => {
    const back = "/shopping?sheet=replace&food=11111111-1111-4111-8111-111111111111";
    const href = newFoodHref(back);
    expect(readBack(href.slice(href.indexOf("?")))).toBe(back);
  });
  it("accepts only the shopping list", () => {
    expect(readBack("?back=%2Fshopping")).toBe("/shopping");
    expect(readBack("?back=%2Fsettings")).toBeNull();
    expect(readBack("?back=https%3A%2F%2Fexample.com%2Fshopping")).toBeNull();
    expect(readBack("?back=%2Fshopping%23x")).toBeNull();
    expect(readBack("")).toBeNull();
  });
  it("adds the chosen food to the list's address", () => {
    expect(withPick("/shopping?sheet=replace&food=a", "b")).toBe("/shopping?sheet=replace&food=a&pick=b");
    expect(withPick("/shopping", "b")).toBe("/shopping?pick=b");
  });
});
