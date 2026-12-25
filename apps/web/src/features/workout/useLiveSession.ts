import { type LiveError, type LiveEvent } from "@sinew/domain";
import { cuesFor, settle } from "@sinew/domain/live-workout";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createCuePlayer, type CuePlayer } from "./cues";
import { CUE_MAX_LAG_MS, instantFor, isActive, liveView, speechFor, step, undoLast, type LiveView, type Session, type SpeechWords } from "./model";
import { clearSession, loadSeen, loadSession, loadSignals, saveSeen, saveSession, saveSignals, type Signals } from "./storage";

/** How often the screen recomputes what it shows. Nothing accumulates: every pass reads the clock and asks the domain. */
const TICK_MS = 250;
/** How often «last seen alive» is written while a workout runs. */
const SEEN_EVERY_MS = 5000;

/**
 * Sessions the person has already been asked about during this page's life. A session that is found in storage when the page
 * opens (after a reload, a crash or a locked screen) is shown behind a «resume?» question; one that was started or
 * resumed here is not. It lives in memory on purpose: a reload forgets it, which is exactly when the question is due.
 */
const acknowledged = new Set<string>();
export const markAcknowledged = (sessionId: string): void => void acknowledged.add(sessionId);

export interface LiveController {
  readonly session: Session | null;
  readonly view: LiveView | null;
  /** The session was found in storage and the person has not said yet whether to go on. Nothing plays meanwhile. */
  readonly needsResume: boolean;
  /** The last instant the app was seen alive before this page opened (device clock), or `null`. */
  readonly lastSeenMs: number | null;
  readonly signals: Signals;
  readonly setSignals: (next: Signals) => void;
  /** False when the device refused to keep the session: it will not survive a reload. */
  readonly kept: boolean;
  readonly error: LiveError | null;
  /** Applies an event now (or at `atMs`). `false` when the machine refused it; `error` then says why. */
  readonly dispatch: (event: LiveEvent, atMs?: number) => boolean;
  /** Takes the last action back; `false` when there is nothing to take back. */
  readonly undo: () => boolean;
  readonly acknowledge: () => void;
  /** Call from a tap: browsers only allow sound after a gesture. */
  readonly unlock: () => void;
  /** Forgets the session on this device (after it is saved or discarded). */
  readonly forget: () => void;
}

export function useLiveSession(words: SpeechWords, language: string): LiveController {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const ref = useRef<Session | null>(session);
  const [now, setNow] = useState(() => Date.now());
  const [signals, setSignalsState] = useState<Signals>(() => loadSignals());
  const [kept, setKept] = useState(true);
  const [error, setError] = useState<LiveError | null>(null);
  const [asked, setAsked] = useState(() => (session === null ? true : acknowledged.has(session.state.sessionId)));
  const [lastSeenMs] = useState(() => loadSeen());
  const player = useRef<CuePlayer | null>(null);
  const lastCue = useRef<number>(Date.now());
  const lastSeenWrite = useRef(0);
  // The latest choices and words, for callbacks that must not change identity every render.
  const live = useRef({ signals, words, language });
  live.current = { signals, words, language };

  const needsResume = session !== null && !asked && isActive(session.state.status);

  const getPlayer = useCallback((): CuePlayer => {
    player.current ??= createCuePlayer();
    return player.current;
  }, []);

  /** Plays the cues that fell between the last pass and `t`; a cue noticed late (page was in the background) is dropped. */
  const runCues = useCallback(
    (current: Session, t: number): void => {
      const before = lastCue.current;
      lastCue.current = t;
      if (t <= before) return;
      const due = cuesFor(current.state, t, before).filter((cue) => cue.atMs >= t - CUE_MAX_LAG_MS);
      if (due.length === 0) return;
      const { signals: chosen, words: spoken, language: lang } = live.current;
      getPlayer().play(due, chosen, (cue) => speechFor(current.state, cue, spoken), lang);
    },
    [getPlayer],
  );

  const commit = useCallback(
    (next: Session, t: number): void => {
      ref.current = next;
      setSession(next);
      setNow(t);
      setKept(saveSession(next));
      runCues(next, t);
    },
    [runCues],
  );

  const dispatch = useCallback(
    (event: LiveEvent, atMs?: number): boolean => {
      const current = ref.current;
      if (current === null) return false;
      const t = atMs ?? instantFor(current.state, Date.now());
      const next = step(current, event, t);
      if (!next.ok) {
        setError(next.error);
        return false;
      }
      setError(null);
      commit(next.value, t);
      return true;
    },
    [commit],
  );

  const undo = useCallback((): boolean => {
    const current = ref.current;
    if (current === null) return false;
    const t = instantFor(current.state, Date.now());
    const back = undoLast(current, t);
    if (back === null) return false;
    setError(null);
    commit(back, t);
    return true;
  }, [commit]);

  const acknowledge = useCallback((): void => {
    const current = ref.current;
    if (current !== null) markAcknowledged(current.state.sessionId);
    lastCue.current = Date.now();
    setAsked(true);
  }, []);

  const forget = useCallback((): void => {
    clearSession();
    ref.current = null;
    setSession(null);
  }, []);

  const setSignals = useCallback((next: Signals): void => {
    setSignalsState(next);
    saveSignals(next);
  }, []);

  const status = session?.state.status;
  const ticking = !needsResume && (status === "running" || status === "resting");

  useEffect(() => {
    if (!ticking) return;
    const tick = (): void => {
      const current = ref.current;
      if (current === null) return;
      const t = instantFor(current.state, Date.now());
      // A phase that ran out by itself is written down at once (the machine is pure: settling twice is the same), so what is
      // kept on the device is never behind what the screen shows.
      const settled = settle(current.state, t);
      if (settled !== current.state) {
        commit({ state: settled, undo: current.undo }, t);
        return;
      }
      setNow(t);
      runCues(current, t);
      if (t - lastSeenWrite.current >= SEEN_EVERY_MS) {
        lastSeenWrite.current = t;
        saveSeen(t);
      }
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") saveSeen(Date.now());
      else tick();
    };
    // The clock is read on every pass, so a throttled timer in a background tab only makes the display late, never wrong.
    const id = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", tick);
    window.addEventListener("pagehide", onVisibility);
    tick();
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", tick);
      window.removeEventListener("pagehide", onVisibility);
    };
  }, [ticking, runCues, commit]);

  useEffect(
    () => () => {
      player.current?.close();
      player.current = null;
      try {
        globalThis.speechSynthesis?.cancel();
      } catch {
        // No voice to stop.
      }
    },
    [],
  );

  const view = useMemo(() => (session === null ? null : liveView(session.state, instantFor(session.state, now))), [session, now]);

  return { session, view, needsResume, lastSeenMs, signals, setSignals, kept, error, dispatch, undo, acknowledge, unlock: () => getPlayer().unlock(), forget };
}
