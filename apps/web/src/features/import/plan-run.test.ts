import { planLegacyImport } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { syntheticBackup } from "../../test-support/legacy-backup";
import { runPlan } from "./plan-run";

const text = JSON.stringify(syntheticBackup());

describe("runPlan (SNW-922)", () => {
  it("gives the plan the importer gives, off the caller's turn", async () => {
    const out = await runPlan(text, {}).result;
    const direct = planLegacyImport(text, {});
    expect(out === "cancelled" ? null : out.ok && out.value.records.length).toBe(direct.ok ? direct.value.records.length : null);
  });

  it("can be cancelled: the answer is «cancelled», never a plan", async () => {
    const run = runPlan(text, {});
    run.cancel();
    expect(await run.result).toBe("cancelled");
  });

  it("a file that is not an Engine backup comes back as the importer's error, not as a crash", async () => {
    const out = await runPlan("{not json", {}).result;
    expect(out !== "cancelled" && !out.ok && out.error.code).toBe("malformed-json");
  });
});
