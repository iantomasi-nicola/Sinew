import { describe, expect, it } from "vitest";
import { createSessionEffort } from "./index";

describe("the effort of a session", () => {
  it("takes the whole numbers 1 to 10 and nothing else: a missing effort is no record, not a zero", () => {
    for (let rpe = 1; rpe <= 10; rpe += 1) expect(createSessionEffort({ id: "a", rpe })).toEqual({ ok: true, value: { id: "a", rpe } });
    for (const rpe of [0, 11, -1, 5.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(createSessionEffort({ id: "a", rpe })).toEqual({ ok: false, error: "invalid-rpe" });
    expect(createSessionEffort({ id: " ", rpe: 5 })).toEqual({ ok: false, error: "invalid-id" });
  });
});
