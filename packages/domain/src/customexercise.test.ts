import { describe, expect, it } from "vitest";
import { createCustomExercise, customNameTaken, sortCustomExercises } from "./customexercise";

describe("custom exercise", () => {
  it("keeps what the person said and orders the muscles in the canonical order", () => {
    const made = createCustomExercise({ id: "a", name: "  Ring   row ", equipment: "rings", muscles: ["arms", "back", "back"], note: " slow " });
    expect(made).toEqual({ ok: true, value: { id: "a", name: "Ring row", equipment: "rings", muscles: ["back", "arms"], note: "slow" } });
  });
  it("accepts a bare name: equipment, muscles and note stay absent (unknown, not empty)", () => {
    const made = createCustomExercise({ id: "a", name: "Dips" });
    expect(made.ok && made.value).toEqual({ id: "a", name: "Dips", muscles: [] });
  });
  it.each([
    [{ id: "", name: "x" }, "invalid-id"],
    [{ id: "a", name: "   " }, "invalid-name"],
    [{ id: "a", name: "---" }, "invalid-name"],
    [{ id: "a", name: "x".repeat(61) }, "invalid-name"],
    [{ id: "a", name: "x", equipment: "laser" }, "invalid-equipment"],
    [{ id: "a", name: "x", muscles: ["wings"] }, "invalid-muscles"],
    [{ id: "a", name: "x", note: "n".repeat(501) }, "invalid-note"],
  ])("refuses %j", (input, code) => {
    expect(createCustomExercise(input)).toEqual({ ok: false, error: code });
  });
  it("sorts by name ignoring accents and finds a duplicate by identity", () => {
    const a = createCustomExercise({ id: "1", name: "Élevazioni" });
    const b = createCustomExercise({ id: "2", name: "Dips" });
    if (!a.ok || !b.ok) throw new Error("fixture");
    expect(sortCustomExercises([a.value, b.value]).map((e) => e.name)).toEqual(["Dips", "Élevazioni"]);
    expect(customNameTaken([a.value], "elevazioni")).toBe(true);
    expect(customNameTaken([a.value], "elevazioni", "1")).toBe(false);
  });
});
