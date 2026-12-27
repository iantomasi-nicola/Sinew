import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GESTURE_MESSAGES, swipeKeys } from "./messages";
import { SWIPES } from "./table";
import { GESTURE_WORDS } from "./words";

const FEATURES = join(__dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
const all = sources(FEATURES).filter((p) => !p.includes("/gestures/"));

describe("the gesture table is the only source of swipes", () => {
  it("every screen that makes a row swipeable takes its word and tone from the table", () => {
    for (const path of all) {
      const text = readFileSync(path, "utf8");
      if (text.includes("onSwipeAway")) expect(text, path).toMatch(/swipeOf\("/);
      if (text.includes("onSwipeForward")) expect(text, path).toMatch(/swipeForwardOf\(/);
      expect(text, path).not.toMatch(/swipeLabel=|swipeTone|swipeForwardLabel=|swipeForwardTone/);
    }
  });
  it("every swipe of the table is used by a screen, and the page has its text in both languages", () => {
    const text = all.map((p) => readFileSync(p, "utf8")).join("\n");
    for (const swipe of SWIPES) {
      expect(text, swipe.id).toContain(`${swipe.direction === "end" ? "swipeForwardOf" : "swipeOf"}("${swipe.id}")`);
      for (const locale of ["it", "en"] as const) {
        expect(GESTURE_WORDS[locale][swipe.id], `${swipe.id} ${locale}`).not.toBe("");
        for (const key of swipeKeys(swipe.id)) expect(GESTURE_MESSAGES[locale][key], `${key} ${locale}`).not.toBe("");
      }
    }
  });
});
