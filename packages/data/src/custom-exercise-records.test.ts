import { describe, expect, it } from "vitest";
import { customExerciseFromData, customExerciseToData } from "./custom-exercise-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const rec = (data: unknown) => ({ collection: "custom_exercises", id: uuid(1), data: data as never, hlc: stamp(1_700_000_000_000), deleted: false });

describe("custom_exercises bridge", () => {
  it("round-trips, orders the muscles and ignores fields from a newer version", () => {
    const made = customExerciseFromData({ id: uuid(1), name: " Ring  row ", equipment: "rings", muscles: ["arms", "back"], note: "x", future: 1 });
    expect(made.ok && customExerciseToData(made.value)).toEqual({ id: uuid(1), name: "Ring row", equipment: "rings", muscles: ["back", "arms"], note: "x" });
  });
  it("leaves out what was not said (never an empty value)", () => {
    const made = customExerciseFromData({ id: uuid(1), name: "Dips", equipment: null, note: null });
    expect(made.ok && customExerciseToData(made.value)).toEqual({ id: uuid(1), name: "Dips", muscles: [] });
  });
  it("quarantines a record that breaks the rules, with a one-line reason", () => {
    for (const bad of [{ id: uuid(1), name: "" }, { id: uuid(1), name: "x", equipment: "laser" }, { id: uuid(1), name: "x", muscles: ["wings"] }, { id: "no", name: "x" }]) {
      const checked = validateRecord(rec(bad), ALL_DOMAIN_COLLECTION_SCHEMAS);
      expect(checked.ok).toBe(false);
      if (!checked.ok) expect(checked.error).not.toContain("\n");
    }
  });
});
