import { toCsv } from "@sinew/data";
import type { IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { makeFmt } from "./format";
import { REPORT_MESSAGES } from "./messages";
import { reportTable } from "./csv";
import { buildWeekReport, type ReportInput } from "./report";

const base: ReportInput = { week: "2026-11-03" as IsoDate, today: "2026-11-05" as IsoDate, meals: [], foods: new Map(), recipes: new Map(), skippedDays: new Set(), limits: null, weighIns: [], wellness: [], sessions: [], activities: [], planned: [], records: [], dismissed: [], movements: [], extraPurchases: [], health: [], photoDays: ["2026-11-03" as IsoDate] };
const f = makeFmt("en", (key) => REPORT_MESSAGES.en[key]);

describe("reportTable", () => {
  it("writes a row per figure and leaves what was not recorded empty, never zero", () => {
    const csv = toCsv(reportTable(buildWeekReport(base), f), { delimiter: ",", decimal: "." });
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Section,Measure,Value,Unit");
    expect(lines).toContain("Training,Total time,,s");
    expect(lines).toContain("Training,Sessions done,0,");
    expect(lines).toContain("Progress photos,Photos in the week,1,");
  });
});
