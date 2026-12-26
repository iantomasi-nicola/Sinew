import { describe, expect, it } from "vitest";
import { pickOfHref } from "./row-keys";

const ID = "00000000-0000-4000-8000-000000000001";

describe("pickOfHref (SNW-3105)", () => {
  it("knows a food or a recipe by the address of its row", () => {
    expect(pickOfHref(`/foods/${ID}`)).toEqual({ kind: "food", id: ID });
    expect(pickOfHref(`/recipes/${ID}`)).toEqual({ kind: "recipe", id: ID });
  });
  it("is nothing for the other links of a list", () => {
    for (const href of ["/foods/new", "/foods/off", "/foods/off?q=pasta", `/foods/${ID}/merge`, "/meals", ""]) expect(pickOfHref(href)).toBeNull();
  });
});
