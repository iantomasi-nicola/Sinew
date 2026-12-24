import { describe, expect, it } from "vitest";
import { journalEntryFromData, journalEntryToData, sorenessDayFromData, sorenessDayToData } from "./lifestyle-records";
import { validateRecord } from "./record";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { stamp, uuid } from "./test-support/fixtures";

const rec = (collection: string, data: unknown) => ({ collection, id: uuid(1), data: data as never, hlc: stamp(1_700_000_000_000), deleted: false });

describe("journal_entries bridge", () => {
  it("round-trips and ignores fields from a newer version", () => {
    const made = journalEntryFromData({ id: uuid(1), day: "2026-10-02", time: "21:15", text: " Gambe ", tags: ["Corsa", "corsa"], future: 1 });
    expect(made.ok && journalEntryToData(made.value)).toEqual({ id: uuid(1), day: "2026-10-02", time: "21:15", text: "Gambe", tags: ["corsa"] });
  });
  it("quarantines a note that breaks the rules, with a one-line reason", () => {
    for (const bad of [{ id: uuid(1), day: "2026-13-01", text: "x" }, { id: uuid(1), day: "2026-10-02", text: "" }, { id: uuid(1), day: "2026-10-02", text: "x", tags: ["a b"] }, { id: "no", day: "2026-10-02", text: "x" }]) {
      const checked = validateRecord(rec("journal_entries", bad), ALL_DOMAIN_COLLECTION_SCHEMAS);
      expect(checked.ok).toBe(false);
      if (!checked.ok) expect(checked.error).not.toContain("\n");
    }
  });
});

describe("soreness_days bridge", () => {
  it("keeps an empty day as an answered «none» and round-trips levels", () => {
    const none = sorenessDayFromData({ id: uuid(1), day: "2026-10-02" });
    expect(none.ok && sorenessDayToData(none.value)).toEqual({ id: uuid(1), day: "2026-10-02", groups: {} });
    const some = sorenessDayFromData({ id: uuid(1), day: "2026-10-02", groups: { core: 3 } });
    expect(some.ok && sorenessDayToData(some.value)).toEqual({ id: uuid(1), day: "2026-10-02", groups: { core: 3 } });
  });
  it("round-trips the old overall reading, with groups unknown or answered", () => {
    const only = sorenessDayFromData({ id: uuid(1), day: "2026-10-02", groups: {}, overall: 6, groupsKnown: false });
    expect(only.ok && sorenessDayToData(only.value)).toEqual({ id: uuid(1), day: "2026-10-02", groups: {}, overall: 6, groupsKnown: false });
    const both = sorenessDayFromData({ id: uuid(1), day: "2026-10-02", groups: { core: 1 }, overall: 0 });
    expect(both.ok && sorenessDayToData(both.value)).toEqual({ id: uuid(1), day: "2026-10-02", groups: { core: 1 }, overall: 0 });
    // A record written before the move has neither field and is read as answered by group.
    const old = sorenessDayFromData({ id: uuid(1), day: "2026-10-02", groups: { core: 1 } });
    expect(old.ok && old.value.groupsKnown).toBe(true);
  });
  it("quarantines an overall out of 0..10, and unknown groups with nothing else", () => {
    for (const bad of [{ overall: 11 }, { overall: 2.5 }, { groupsKnown: false }, { groupsKnown: false, overall: 3, groups: { core: 1 } }]) {
      expect(validateRecord(rec("soreness_days", { id: uuid(1), day: "2026-10-02", ...bad }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    }
  });
  it("quarantines an unknown group or a level out of 1..3", () => {
    expect(validateRecord(rec("soreness_days", { id: uuid(1), day: "2026-10-02", groups: { knee: 1 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
    expect(validateRecord(rec("soreness_days", { id: uuid(1), day: "2026-10-02", groups: { core: 0 } }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
