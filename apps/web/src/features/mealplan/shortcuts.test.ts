import { describe, expect, it } from "vitest";
import { isTyping, SHORTCUTS, shortcutOf, type KeyLike } from "./shortcuts";

const key = (over: Partial<KeyLike>): KeyLike => ({ altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: "KeyO", repeat: false, ...over });

describe("shortcutOf", () => {
  it("is Alt+Shift with the key's code, never the bare key and never with Ctrl or Cmd", () => {
    expect(shortcutOf(key({}))).toBe("today");
    expect(shortcutOf(key({ code: "ArrowLeft" }))).toBe("prev");
    expect(shortcutOf(key({ altKey: false }))).toBeNull();
    expect(shortcutOf(key({ shiftKey: false }))).toBeNull();
    expect(shortcutOf(key({ ctrlKey: true }))).toBeNull();
    expect(shortcutOf(key({ metaKey: true }))).toBeNull();
    expect(shortcutOf(key({ code: "KeyZ" }))).toBeNull();
  });

  it("does not fire again while the key is held", () => {
    expect(shortcutOf(key({ repeat: true }))).toBeNull();
  });

  it("uses each key once, and none of the letters the browsers keep for Alt+Shift", () => {
    const codes = SHORTCUTS.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const reserved of ["KeyT", "KeyB", "KeyA", "KeyI", "KeyM"]) expect(codes).not.toContain(reserved);
  });
});

describe("isTyping", () => {
  it("is true in a field and false elsewhere", () => {
    expect(isTyping(document.createElement("input"))).toBe(true);
    expect(isTyping(document.createElement("textarea"))).toBe(true);
    expect(isTyping(document.createElement("button"))).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
