import { workoutSessionToData } from "@sinew/data";
import { parseScript } from "@sinew/domain";
import { apply, start, toSavedSession } from "@sinew/domain/live-workout";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime } from "../../test-support/runtime";
import { canvasToFile, downloadFile, wrapText } from "./storyCanvas";
import { storyContent, type StoryLabels } from "./storyModel";

/** A recording canvas: jsdom has none, so the drawing calls are captured and the texts that were painted can be read back. */
const painted: string[] = [];
const fakeContext = new Proxy(
  { measureText: (text: string) => ({ width: text.length * 10 }), roundRect: () => undefined },
  {
    get: (target, prop: string) => {
      if (prop in target) return (target as Record<string, unknown>)[prop];
      if (prop === "fillText") return (text: string) => void painted.push(text);
      return () => undefined;
    },
    set: () => true,
  },
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  localStorage.clear();
  painted.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => fakeContext as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => cb(new Blob(["png"], { type: "image/png" })));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function savedSession() {
  const parsed = parseScript("# Pull day\n2x10 Pull-up +10kg");
  if (!parsed.ok) throw new Error("script");
  const started = start(parsed.value, NOON - 1000, { sessionId: uuid(70) });
  if (!started.ok) throw new Error("start");
  let state = started.value;
  for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 10, loadKg: 10, rir: 2 }], [60, { type: "finish" }]] as const) {
    const next = apply(state, event, NOON - 1000 + dt * 1000);
    if (!next.ok) throw new Error("apply");
    state = next.value;
  }
  const saved = toSavedSession(state);
  if (!saved.ok) throw new Error("save");
  return saved.value;
}

describe("Training — share as a story", () => {
  it("opens from the detail of a session, draws the picture on this device and downloads it when the browser cannot share files", async () => {
    const test = await createTestRuntime();
    const s = savedSession();
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    await open(`/training/log/session/${s.id}`, test);
    await userEvent.click(await screen.findByRole("link", { name: "Condividi" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Condividi come story" })).toBeTruthy();
    await waitFor(() => expect(painted).toContain("Pull day"));
    expect(painted).toContain("Sinew");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    await userEvent.click(screen.getByRole("button", { name: "Condividi" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(await screen.findByText("Immagine scaricata")).toBeTruthy();
  });

  it("only what is ticked is drawn, and the choice is in the address", async () => {
    const test = await createTestRuntime();
    const s = savedSession();
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    const router = await open(`/training/log/session/${s.id}/share?show=title`, test);
    await waitFor(() => expect(painted).toContain("Pull day"));
    expect(painted).not.toContain("Volume");
    expect(painted.some((p) => p.includes("100"))).toBe(false);
    await userEvent.click(await screen.findByRole("button", { name: "Volume" }));
    await waitFor(() => expect(painted).toContain("Volume"));
    expect(router.state.location.search).toContain("volume");
  });

  it("shares the file with the system sheet when the browser can, and does not download then", async () => {
    const test = await createTestRuntime();
    const s = savedSession();
    await put(test, "workout_sessions", s.id, workoutSessionToData(s));
    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    await open(`/training/log/session/${s.id}/share`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Condividi" }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    const arg = (share.mock.calls[0] as unknown as [{ files: File[] }])[0];
    expect(arg.files[0]?.type).toBe("image/png");
    expect(await screen.findByText("Condivisa")).toBeTruthy();
    Reflect.deleteProperty(navigator, "share");
    Reflect.deleteProperty(navigator, "canShare");
  });

  it("an unknown workout says so instead of drawing", async () => {
    const test = await createTestRuntime();
    await open("/training/log/session/nothing/share", test);
    expect((await screen.findAllByText("Seduta non trovata")).length).toBeGreaterThan(0);
  });
});

describe("story pure parts", () => {
  const measure = (text: string): number => text.length * 10;
  it("wrapText keeps words whole, stops at the line limit with an ellipsis, and never loops on a word wider than the line", () => {
    expect(wrapText(measure, "uno due tre quattro", 80, 5)).toEqual(["uno due", "tre", "quattro"]);
    expect(wrapText(measure, "uno due tre quattro", 80, 2)).toEqual(["uno due", "tre…"]);
    expect(wrapText(measure, "supercalifragilistico", 50, 3)).toEqual(["supercalifragilistico"]);
    expect(wrapText(measure, "", 50, 3)).toEqual([]);
  });
  it("storyContent keeps only what the model has: no figure for a missing section (never an empty one)", () => {
    const labels: StoryLabels = { duration: "Tempo", sets: "Serie", volume: "Volume", distance: "Distanza", pace: "Ritmo", heartRate: "FC", elevation: "Dislivello", records: "Record", kg: "kg", km: "km", pacePerKm: "/km", bpm: "bpm", meters: "m" };
    const content = storyContent({ visibleSections: ["title", "volume"], title: "Pull day", volume: { kg: 200, text: "200,0", countedSets: 2, uncountedSets: 0 } }, labels, null);
    expect(content).toEqual({ title: "Pull day", date: null, figures: [{ label: "Volume", value: "200,0", unit: "kg" }], records: [], recordsLabel: "Record" });
  });
  it("canvasToFile gives null when the browser cannot encode, and downloadFile uses a link that stays on the device", async () => {
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "toBlob").mockImplementation((cb) => cb(null));
    expect(await canvasToFile(canvas, "x.png")).toBeNull();
    URL.createObjectURL = vi.fn(() => "blob:y");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    expect(downloadFile(new File(["a"], "x.png", { type: "image/png" }))).toBe("downloaded");
    expect(click).toHaveBeenCalledOnce();
  });
});
