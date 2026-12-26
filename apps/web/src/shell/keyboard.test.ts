import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTextField, startKeyboardWatch } from "./keyboard";

/** A visual viewport that a test can resize, like the browser does when the keyboard rises. */
class FakeViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  resizeTo(height: number): void {
    this.height = height;
    this.dispatchEvent(new Event("resize"));
  }
}

describe("isTextField", () => {
  it("is true for fields that raise the keyboard and false for the rest", () => {
    const make = (tag: string, type?: string): Element => {
      const el = document.createElement(tag);
      if (type !== undefined) el.setAttribute("type", type);
      return el;
    };
    expect(isTextField(make("input", "search"))).toBe(true);
    expect(isTextField(make("input"))).toBe(true);
    expect(isTextField(make("textarea"))).toBe(true);
    for (const type of ["checkbox", "radio", "button", "file", "range"]) expect(isTextField(make("input", type))).toBe(false);
    expect(isTextField(make("button"))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});

describe("startKeyboardWatch", () => {
  let viewport: FakeViewport;
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom has no scrolling.
    Element.prototype.scrollIntoView = vi.fn();
    viewport = new FakeViewport();
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    document.body.innerHTML = '<input id="q" type="search" /><button id="b">b</button>';
    stop = startKeyboardWatch();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    document.documentElement.removeAttribute("data-keyboard");
    document.documentElement.removeAttribute("style");
  });
  const root = document.documentElement;
  const settle = (): void => void vi.advanceTimersByTime(50);

  it("publishes the visible height, and the flag only while a text field has the focus and the height fell by more than 20%", () => {
    expect(root.style.getPropertyValue("--visual-viewport-height")).toBe("800px");
    // Height drops with nothing in use (a browser bar sliding): not a keyboard.
    viewport.resizeTo(700);
    settle();
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    viewport.resizeTo(800);
    document.getElementById("q")?.focus();
    settle();
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    viewport.resizeTo(360);
    settle();
    expect(root.getAttribute("data-keyboard")).toBe("open");
    expect(root.style.getPropertyValue("--visual-viewport-height")).toBe("360px");
  });

  it("clears the flag when the keyboard goes away or the focus leaves the field", () => {
    document.getElementById("q")?.focus();
    viewport.resizeTo(360);
    settle();
    expect(root.getAttribute("data-keyboard")).toBe("open");
    document.getElementById("b")?.focus();
    settle();
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    document.getElementById("q")?.focus();
    settle();
    expect(root.getAttribute("data-keyboard")).toBe("open");
    viewport.resizeTo(800);
    settle();
    expect(root.hasAttribute("data-keyboard")).toBe(false);
  });

  it("brings the field in use into view while the keyboard is open", () => {
    const field = document.getElementById("q") as HTMLElement;
    const reveal = vi.fn();
    field.scrollIntoView = reveal;
    field.focus();
    viewport.resizeTo(360);
    settle();
    expect(reveal).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });
});
