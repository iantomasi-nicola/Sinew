import { parseScript, type ParseIssue } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { issueText } from "./issueText";

/* One broken script per message of the parser (SNW-471): each must come out in Italian, with the numbers and the quoted text of the original. */
const BROKEN: readonly string[] = [
  "10m Z1\u0001", "10m Z1 \"a\\q\"", "10m Z1 \"open", `10m Z1 "${"x".repeat(201)}"`, `# ${"t".repeat(201)}\n10m Z1`, "#\n10m Z1", "", "# only a title",
  "3x (10m Z1", "10m Z1)", "(10m Z1)", "emom (1x3 Pull-up)", "emom\n10m Z1", "amrap 700m (1x3 Pull-up)", "circuit (1x3 Pull-up)", "0x (10m Z1)", "3x\n10m Z1",
  "3x (3x (3x (3x (3x (3x (3x (3x (3x (10m Z1))))))))))", "1000x (1000x (10m Z1))", "3x (10m Z1) 10m Z1", "3x ()", "hello world", "3x 10m Z1", "Z1 10m",
  "rest", "rest abc", "rest 90q", "rest 25h", "rest 90s extra", "400.5mtr Z1", "2000km Z1", "10m Z9", "10m 95%", "10m 0% pace", "10m rpe 11", "10m Z1 extra",
  "0x8 Squat", "3x0 Squat", "3x8", `3x8 ${"n".repeat(81)}`, "3x8 Squat \"a\" \"b\"", "3x8 Squat 60kg 70kg", "3x8 Squat 2000kg", "3x8 Squat 600%1RM", "3x8 Squat rir 11", "3x8 Squat rir 1 rir 2",
  "3x8 Squat rest 90s rest 60s", "3x8 Squat what", "3x0s Plank", "10m Z1 \"label\" more",
];

describe("the parser's problems in Italian", () => {
  it("every message the parser can give for these scripts has a translation", () => {
    const seen = new Set<string>();
    const missing: ParseIssue[] = [];
    for (const script of BROKEN) {
      const parsed = parseScript(script);
      if (parsed.ok) continue;
      for (const issue of parsed.error) {
        seen.add(issue.message);
        if (!issueText(issue, "it").translated) missing.push(issue);
      }
    }
    expect(missing.map((i) => i.message)).toEqual([]);
    expect(seen.size).toBeGreaterThan(40);
  });

  it("carries the numbers and the quoted text over", () => {
    const it = (script: string): string => {
      const parsed = parseScript(script);
      if (parsed.ok) throw new Error("valid");
      return issueText(parsed.error[0] as ParseIssue, "it").text;
    };
    expect(it("10m Z9")).toBe("La zona deve essere da Z1 a Z7.");
    expect(it("3x8 Squat rir 11")).toBe("rir vuole un numero da 0 a 10.");
    expect(it("hello world")).toMatch(/^Passo sconosciuto "hello"/);
  });

  it("leaves English as it is, and a message it does not know as the parser's English, said to be untranslated", () => {
    const issue = { line: 1, column: 1, message: "Something new." };
    expect(issueText(issue, "en")).toEqual({ text: "Something new.", translated: true });
    expect(issueText(issue, "it")).toEqual({ text: "Something new.", translated: false });
  });
});
