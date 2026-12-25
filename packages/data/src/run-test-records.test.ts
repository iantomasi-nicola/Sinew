import { createRunTest, type IsoDate, type RunTestInput } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { runTestFromData, runTestToData } from "./index";

const id = "00000000-0000-4000-8000-000000000001";
const base = { id, day: "2026-12-01" as IsoDate };
const inputs: readonly RunTestInput[] = [
  { ...base, kind: "5k" },
  { ...base, kind: "5k", durationSeconds: 1290, note: "vento" },
  { ...base, kind: "30min", distanceMeters: 7400 },
];

describe("run_tests bridge", () => {
  it("goes out as JSON and comes back the same; an outcome never typed stays absent", () => {
    for (const input of inputs) {
      const made = createRunTest(input);
      if (!made.ok) throw new Error(made.error);
      const data: unknown = JSON.parse(JSON.stringify(runTestToData(made.value)));
      expect(runTestFromData(data)).toEqual({ ok: true, value: made.value });
    }
    expect(runTestToData(createRunTestOk(inputs[0]!))).toEqual({ id, day: "2026-12-01", kind: "5k" });
  });
  it("ignores fields it does not know and reads null as absent, not as 0", () => {
    const read = runTestFromData({ ...inputs[1], distanceMeters: null, futureField: 1 });
    expect(read).toMatchObject({ ok: true, value: { durationSeconds: 1290 } });
    if (read.ok) expect(read.value.distanceMeters).toBeUndefined();
  });
  it("ends in one line for anything else", () => {
    for (const bad of [null, {}, { ...inputs[0], kind: "marathon" }, { ...inputs[0], day: "2026-13-01" }, { ...inputs[1], durationSeconds: "1290" }, { ...inputs[1], durationSeconds: 0 }]) {
      const read = runTestFromData(bad);
      expect(read.ok).toBe(false);
      if (!read.ok) expect(read.error).not.toContain("\n");
    }
  });
});

function createRunTestOk(input: RunTestInput) {
  const made = createRunTest(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
}
