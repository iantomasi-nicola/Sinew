import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* public/notification-click.js is plain JavaScript run by the service worker: it is loaded here with a fake `self`. */
const source = readFileSync(join(process.cwd(), "public/notification-click.js"), "utf8");

interface Fake {
  readonly posted: unknown[];
  readonly opened: string[];
  readonly focused: number;
  click(options: { action?: string; data?: unknown }): Promise<void>;
}

function load(windows: number): Fake {
  const posted: unknown[] = [];
  const opened: string[] = [];
  let focused = 0;
  let handler: ((event: unknown) => void) | undefined;
  const client = { postMessage: (m: unknown) => posted.push(m), navigate: async () => undefined, focus: async () => void (focused += 1) };
  const self = {
    location: { origin: "https://app.test" },
    addEventListener: (_: string, h: (event: unknown) => void) => (handler = h),
    clients: { matchAll: async () => Array.from({ length: windows }, () => client), openWindow: async (url: string) => void opened.push(url) },
  };
  new Function("self", source)(self);
  return {
    posted,
    opened,
    get focused() {
      return focused;
    },
    async click({ action = "", data }) {
      let work: Promise<void> = Promise.resolve();
      handler?.({ action, notification: { close: () => undefined, data }, waitUntil: (p: Promise<void>) => void (work = p) });
      await work;
    },
  };
}

describe("a tap on a reminder", () => {
  it("«Taken» passes the day and time to the open page and does not bring it to the front", async () => {
    const sw = load(1);
    await sw.click({ action: "taken", data: { path: "/checkin/supplements", taken: { day: "2026-11-02", clock: "12:00" } } });
    expect(sw.posted).toEqual([{ type: "sinew:take-doses", day: "2026-11-02", clock: "12:00" }]);
    expect(sw.focused).toBe(0);
    expect(sw.opened).toEqual([]);
  });
  it("«Taken» with no window open opens the supplements screen instead, and a malformed one is a plain tap", async () => {
    const none = load(0);
    await none.click({ action: "taken", data: { taken: { day: "2026-11-02", clock: "12:00" } } });
    expect(none.opened).toEqual(["https://app.test/checkin/supplements"]);
    const bad = load(1);
    await bad.click({ action: "taken", data: { path: "/checkin", taken: { day: "x", clock: "12:00" } } });
    expect(bad.posted).toEqual([]);
    expect(bad.focused).toBe(1);
  });
  it("a plain tap goes to the screen of the reminder, in the window that is open", async () => {
    const sw = load(1);
    await sw.click({ data: { path: "/checkin" } });
    expect(sw.posted).toEqual([]);
    expect(sw.focused).toBe(1);
  });
});
