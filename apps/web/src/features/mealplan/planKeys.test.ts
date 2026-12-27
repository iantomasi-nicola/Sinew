import { describe, expect, it } from "vitest";
import { focusOf, neighbour, planKeyOf, stopFor, type PlanKeyEvent } from "./planKeys";
import { SHORTCUTS, shortcutOf } from "./shortcuts";

const press = (over: Partial<PlanKeyEvent>): PlanKeyEvent => ({ key: "", code: "", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, repeat: false, ...over });

describe("keys of the plan", () => {
  it("maps the arrows, the letters and Delete", () => {
    expect(planKeyOf(press({ key: "ArrowUp" }))).toBe("up");
    expect(planKeyOf(press({ key: "ArrowDown" }))).toBe("down");
    expect(planKeyOf(press({ key: "a", code: "KeyA" }))).toBe("add");
    expect(planKeyOf(press({ key: "c", code: "KeyC" }))).toBe("copy");
    expect(planKeyOf(press({ key: "v", code: "KeyV" }))).toBe("paste");
    expect(planKeyOf(press({ key: "s", code: "KeyS" }))).toBe("swap");
    expect(planKeyOf(press({ key: "e", code: "KeyE" }))).toBe("eat");
    expect(planKeyOf(press({ key: "x", code: "KeyX" }))).toBe("skip");
    expect(planKeyOf(press({ key: "X", code: "KeyX", shiftKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "E", code: "KeyE", shiftKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "C", code: "KeyC", shiftKey: true }))).toBe("copyDay");
    expect(planKeyOf(press({ key: "V", code: "KeyV", shiftKey: true }))).toBe("pasteDay");
    expect(planKeyOf(press({ key: "S", code: "KeyS", shiftKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "Delete" }))).toBe("remove");
    expect(planKeyOf(press({ key: "Backspace" }))).toBe("remove");
    expect(planKeyOf(press({ key: "Delete", shiftKey: true }))).toBe("clear");
  });
  it("never takes a key with Ctrl, Cmd or Alt, so the browser's copy and paste stay its own", () => {
    expect(planKeyOf(press({ key: "c", code: "KeyC", ctrlKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "v", code: "KeyV", metaKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "Delete", altKey: true }))).toBeNull();
  });
  it("does not collide with the Alt+Shift shortcuts: Alt+Shift+V is the view, V alone is paste", () => {
    const alt = press({ key: "V", code: "KeyV", altKey: true, shiftKey: true });
    expect(planKeyOf(alt)).toBeNull();
    expect(shortcutOf(alt)).toBe("view");
    expect(shortcutOf(press({ key: "v", code: "KeyV" }))).toBeNull();
    // and no letter of the plan keys is taken twice
    expect(SHORTCUTS.every((s) => planKeyOf(press({ key: s.keycap, code: s.code, altKey: true, shiftKey: true })) === null)).toBe(true);
  });
  it("a held key does not repeat a removal or a paste, but the arrows keep moving", () => {
    expect(planKeyOf(press({ key: "Delete", repeat: true }))).toBeNull();
    expect(planKeyOf(press({ key: "v", code: "KeyV", repeat: true }))).toBeNull();
    expect(planKeyOf(press({ key: "ArrowDown", repeat: true }))).toBe("down");
  });
  it("Shift with an arrow or a letter is not a plan key", () => {
    expect(planKeyOf(press({ key: "ArrowDown", shiftKey: true }))).toBeNull();
    expect(planKeyOf(press({ key: "S", code: "KeyS", shiftKey: true }))).toBeNull();
    // Shift+C and Shift+V are the keys of the whole day.
    expect(planKeyOf(press({ key: "C", code: "KeyC", shiftKey: true }))).toBe("copyDay");
    expect(planKeyOf(press({ key: "V", code: "KeyV", shiftKey: true }))).toBe("pasteDay");
  });
});

function build(): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = `
    <div data-plan-meal="2026-11-10|lunch">
      <a id="a" href="#a" data-plan-stop data-plan-item="a">A</a>
      <a id="b" href="#b" data-plan-stop data-plan-item="b">B</a>
      <a id="plus" href="#p">+</a>
    </div>
    <div data-plan-meal="2026-11-10|dinner"><a id="empty" href="#e" data-plan-stop>add</a></div>`;
  document.body.append(root);
  return root;
}

describe("where the focus is", () => {
  it("reads the entry and the meal of the focused element", () => {
    const root = build();
    expect(focusOf(root.querySelector("#b"))).toEqual({ item: "b", meal: { day: "2026-11-10", slot: "lunch" }, day: "2026-11-10" });
    expect(focusOf(root.querySelector("#plus"))).toEqual({ item: null, meal: { day: "2026-11-10", slot: "lunch" }, day: "2026-11-10" });
    expect(focusOf(document.body)).toEqual({ item: null, meal: null, day: null });
    root.remove();
  });
  it("steps between the stops in reading order and stops at the ends", () => {
    const root = build();
    expect(neighbour(root, root.querySelector("#a"), 1)?.id).toBe("b");
    expect(neighbour(root, root.querySelector("#b"), 1)?.id).toBe("empty");
    expect(neighbour(root, root.querySelector("#empty"), -1)?.id).toBe("b");
    expect(neighbour(root, root.querySelector("#empty"), 1)).toBeNull();
    expect(neighbour(root, root.querySelector("#plus"), 1)?.id).toBe("a");
    root.remove();
  });
  it("finds the stop of an entry, or of its meal when the entry is gone", () => {
    const root = build();
    expect(stopFor(root, { item: "b" })?.id).toBe("b");
    expect(stopFor(root, { item: "gone", meal: { day: "2026-11-10" as never, slot: "dinner" } })?.id).toBe("empty");
    root.remove();
  });
});
