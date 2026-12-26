import { describe, expect, it } from "vitest";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { validateRecord, type StoredRecord } from "./record";
import {
  findScriptReferences,
  SCRIPT_REFERENCES_COLLECTION,
  SCRIPT_REFERENCES_COLLECTION_SCHEMAS,
  SCRIPT_REFERENCES_ID,
  scriptReferencesFromData,
  scriptReferencesToData,
} from "./script-references-records";
import { stamp } from "./test-support/fixtures";

// Synthetic data only.
const rec = (data: unknown, deleted = false): StoredRecord => ({ collection: SCRIPT_REFERENCES_COLLECTION, id: SCRIPT_REFERENCES_ID, data: data as StoredRecord["data"], hlc: stamp(1), deleted });
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("script_references: the person's own reference values of the script editor (SNW-445)", () => {
  it("round trips all six values, and only the ones that are set", () => {
    const all = { paceSecondsPerKm: 300, ftpWatts: 250, hrBpm: 185, distancePaceSecondsPerKm: 330, secondsPerRep: 3.5, defaultRestSeconds: 90 };
    expect(scriptReferencesFromData(json(scriptReferencesToData(all)))).toEqual({ ok: true, value: all });
    expect(scriptReferencesToData({ ftpWatts: 250 })).toEqual({ ftpWatts: 250 });
    expect(scriptReferencesFromData({})).toEqual({ ok: true, value: {} });
  });

  it("refuses what is not a positive number, in one line, and ignores fields of a newer version", () => {
    for (const bad of [0, -5, Number.NaN, "300", null]) {
      const r = scriptReferencesFromData({ paceSecondsPerKm: bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).not.toContain("\n");
    }
    expect(scriptReferencesFromData({ ftpWatts: 250, future: 1 })).toEqual({ ok: true, value: { ftpWatts: 250 } });
  });

  it("is found under the fixed id; a deleted one is missing, an invalid one says why", () => {
    expect(findScriptReferences([])).toEqual({ status: "missing" });
    expect(findScriptReferences([rec({ ftpWatts: 250 })])).toEqual({ status: "ok", references: { ftpWatts: 250 } });
    expect(findScriptReferences([rec({ ftpWatts: 250 }, true)])).toEqual({ status: "missing" });
    expect(findScriptReferences([rec({ ftpWatts: 0 })]).status).toBe("invalid");
  });

  it("is a collection of the app's schemas, validated on the way in", () => {
    expect(Object.keys(SCRIPT_REFERENCES_COLLECTION_SCHEMAS)).toEqual([SCRIPT_REFERENCES_COLLECTION]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toContain(SCRIPT_REFERENCES_COLLECTION);
    expect(validateRecord(rec({ ftpWatts: 250 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord(rec({ ftpWatts: -1 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
