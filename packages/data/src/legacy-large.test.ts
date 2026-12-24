import { describe, it } from "vitest";
import { planLegacyImport } from "./legacy-import";
import { legacyLargeBackup } from "./test-support/legacy-large-fixture";

describe("probe", () => {
  it("plans", () => {
    const { backup } = legacyLargeBackup();
    const p = planLegacyImport(backup);
    if (!p.ok) throw new Error("x");
    const g = new Map<string, number>();
    for (const q of p.value.quarantine) { const k = q.path.split("/")[0] + " | " + q.reason.replace(/[0-9.]+/g, "N").slice(0, 90); g.set(k, (g.get(k) ?? 0) + 1); }
    console.log([...g].map(([k, v]) => v + " " + k).join("\n"));
    console.log(p.value.parity.filter((x) => x.name.includes("+")).map((x) => `${x.matches} ${x.name} ${x.legacy}/${x.imported}`).join("\n"));
    console.log(JSON.stringify(p.value.warnings.slice(0, 5)), p.value.unmapped.slice(0,8));
  }, 60000);
});
