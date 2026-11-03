import { parseScript } from "@sinew/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { startSession, step, type Session } from "./model";
import { clearSession, DEFAULT_SIGNALS, loadScript, loadSeen, loadSession, loadSignals, PREFS_KEY, saveScript, saveSeen, saveSession, saveSignals, SEEN_KEY, SESSION_KEY } from "./storage";

const T0 = 1_000_000;

function sample(): Session {
  const parsed = parseScript(`# Forza e corsa\n10m Z1 "riscaldamento"\n3x8 Pull-up +10kg rir 2 rest 90s\nemom 2m (1x10 Push-up)\namrap 5m (1x5 Pull-up, 1x10 Push-up)\n4x (400mtr 95% pace, rest 60s)`);
  if (!parsed.ok) throw new Error("script");
  const made = startSession(parsed.value, T0, { sessionId: "s1", defaultRestSeconds: 60 });
  if (!made.ok) throw new Error("start");
  const begun = step(made.value, { type: "begin" }, T0);
  if (!begun.ok) throw new Error("begin");
  const paused = step(begun.value, { type: "pause" }, T0 + 5000);
  if (!paused.ok) throw new Error("pause");
  return paused.value;
}

beforeEach(() => {
  clearSession();
  localStorage.clear();
});

describe("the session on the device", () => {
  it("comes back from storage exactly as it was written, phases, entries, pauses and undo included", () => {
    const session = sample();
    expect(saveSession(session)).toBe(true);
    // The in-memory copy is what a reload would not have: read what really is in storage.
    const raw = localStorage.getItem(SESSION_KEY);
    expect(raw).not.toBeNull();
    clearMemoryOnly(raw ?? "");
    const back = loadSession();
    expect(back).toEqual(JSON.parse(JSON.stringify(session)));
    expect(back?.state.pauses).toEqual([{ fromMs: T0 + 5000 }]);
    expect(back?.undo).toHaveLength(2);
  });

  it("ignores something in storage that is not a session, without throwing", () => {
    for (const junk of ["", "not json", "{}", JSON.stringify({ v: 1, state: { version: 1 }, undo: [] }), JSON.stringify({ v: 2, state: {}, undo: [] })]) {
      clearMemoryOnly(junk);
      expect(loadSession()).toBeNull();
    }
  });

  it("refuses a session whose phase has an unknown kind", () => {
    const session = sample();
    const broken = JSON.parse(JSON.stringify({ v: 1, state: session.state, undo: session.undo })) as { state: { phases: { kind: string }[] } };
    (broken.state.phases[0] as { kind: string }).kind = "dance";
    clearMemoryOnly(JSON.stringify(broken));
    expect(loadSession()).toBeNull();
  });

  it("keeps the session in memory when the device refuses to store it, and says so", () => {
    const session = sample();
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(saveSession(session)).toBe(false);
    spy.mockRestore();
    expect(loadSession()).toEqual(session);
  });

  it("forgets the session and the last-seen time", () => {
    saveSession(sample());
    saveSeen(123);
    clearSession();
    expect(loadSession()).toBeNull();
    expect(loadSeen()).toBeNull();
  });
});

describe("the last-seen time", () => {
  it("is a number or nothing", () => {
    expect(loadSeen()).toBeNull();
    saveSeen(1234);
    expect(loadSeen()).toBe(1234);
    localStorage.setItem(SEEN_KEY, "yesterday");
    expect(loadSeen()).toBeNull();
  });
});

describe("the signals", () => {
  it("start with sound and vibration on, the voice off, and are remembered", () => {
    expect(loadSignals()).toEqual(DEFAULT_SIGNALS);
    expect(DEFAULT_SIGNALS).toMatchObject({ sound: true, vibration: true, voice: false });
    saveSignals({ sound: false, vibration: true, voice: true, soundVolume: 0.3, voiceVolume: 1 });
    expect(loadSignals()).toEqual({ sound: false, vibration: true, voice: true, soundVolume: 0.3, voiceVolume: 1 });
  });
  it("fall back to the defaults when what is stored is wrong", () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sound: "yes", vibration: true, voice: false, soundVolume: 5, voiceVolume: 1 }));
    expect(loadSignals()).toEqual(DEFAULT_SIGNALS);
    localStorage.setItem(PREFS_KEY, "{");
    expect(loadSignals()).toEqual(DEFAULT_SIGNALS);
  });
});

describe("the script draft", () => {
  it("is kept, and an empty one removes the key", () => {
    saveScript("10m Z1");
    expect(loadScript()).toBe("10m Z1");
    saveScript("");
    expect(loadScript()).toBe("");
    expect(localStorage.getItem("sinew.workout.script.v1")).toBeNull();
  });
});

/** Puts `raw` in storage and drops the in-memory copy, which is what opening the page again does. */
function clearMemoryOnly(raw: string): void {
  clearSession();
  localStorage.setItem(SESSION_KEY, raw);
}
