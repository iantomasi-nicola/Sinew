import { createPlanItem, createPlannedWorkout, createRaceGoal } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { day, must, qty, uuid } from "../../test-support/kitchen";
import { buildIcs, escapeText, fold, type IcsInput, type IcsOptions } from "./ics";

const FROM = day("2026-11-12");
const run = must(createPlannedWorkout({ id: uuid(1), day: day("2026-11-13"), startTime: "07:30", title: "Corsa; facile, Z2", sport: "running", script: "30m Z2\n", durationSeconds: 1800, source: "local", sync: "local-only" }));
const gym = must(createPlannedWorkout({ id: uuid(2), day: day("2026-11-14"), title: "Forza", sport: "strength", script: "SEGRETO", source: "local", sync: "local-only" }));
const past = must(createPlannedWorkout({ id: uuid(3), day: day("2026-11-11"), title: "Ieri", sport: "running", script: "", source: "local", sync: "local-only" }));
const race = must(createRaceGoal({ id: uuid(4), name: "Sotto Zero", day: day("2026-12-01"), distanceMeters: 10000 }));
const meal = (n: number, d: string) => must(createPlanItem({ id: uuid(10 + n), day: day(d), slot: "lunch", ref: { kind: "food", foodId: uuid(99), quantity: qty(100, "g") } }));

const input: IcsInput = { workouts: [gym, past, run], races: [race], plan: [meal(1, "2026-11-13"), meal(2, "2026-11-13"), meal(3, "2026-11-10")] };
const options: IcsOptions = {
  from: FROM,
  include: { workouts: true, races: true, meals: true },
  stamp: "20261112T080000Z",
  mealsTitle: (n) => `Pasti pianificati (${String(n)})`,
  raceTitle: (name) => `Gara: ${name}`,
};

describe("buildIcs", () => {
  it("keeps only what is planned from the day on, in order, with CRLF line ends", () => {
    const ics = buildIcs(input, options);
    expect(ics.events).toBe(4);
    expect(ics.text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.text).not.toContain("Ieri");
    expect(ics.text.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics.text).toContain("DTSTART:20261113T073000\r\nDURATION:PT1800S");
    expect(ics.text).toContain("DTSTART;VALUE=DATE:20261114\r\nDTEND;VALUE=DATE:20261115");
    expect(ics.text).toContain("SUMMARY:Corsa\\; facile\\, Z2");
    expect(ics.text).toContain("SUMMARY:Pasti pianificati (2)");
    expect(ics.text).toContain("SUMMARY:Gara: Sotto Zero\r\nDESCRIPTION:10 km");
  });
  it("carries no script, no food and no measurement", () => {
    const text = buildIcs(input, options).text;
    expect(text).not.toContain("SEGRETO");
    expect(text).not.toContain("30m Z2");
    expect(text).not.toContain(uuid(99));
  });
  it("leaves a kind out when it is not asked for, and is the same for the same input", () => {
    const only = buildIcs(input, { ...options, include: { workouts: false, races: true, meals: false } });
    expect(only.events).toBe(1);
    expect(buildIcs(input, options)).toEqual(buildIcs(input, options));
    expect(buildIcs({ workouts: [], races: [], plan: [] }, options).events).toBe(0);
  });
});

describe("text rules", () => {
  it("escapes backslash, semicolon, comma and newline", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });
  it("folds at 75 octets without cutting a character", () => {
    const line = `SUMMARY:${"è".repeat(60)}`;
    const folded = fold(line).split("\r\n");
    expect(folded.length).toBeGreaterThan(1);
    for (const part of folded) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });
});
