import type { Cue, CueId } from "@sinew/domain";
import type { Signals } from "./storage";

/*
  The signals of a live workout: a sober beep (WebAudio, no files), a vibration and the voice (speechSynthesis), each one
  switched on or off by the person, the beep and the voice with their own volume. The domain says WHICH cue falls in
  a window of time; this file only turns a cue into something you can hear or feel. Every browser API is optional and
  every call is guarded: a phone without vibration or a browser without voices simply does less, never fails.
*/

/** The more urgent a cue, the later it sorts; when several fall in one moment only the most urgent beeps. */
const PRIORITY: Readonly<Record<CueId, number>> = {
  "countdown-3": 1,
  "countdown-2": 1,
  "countdown-1": 1,
  halfway: 2,
  "last-set": 2,
  "phase-start": 3,
  "rest-end": 4,
  finished: 5,
};

type Tone = Readonly<{ hz: number; at: number; length: number }>;

const TONES: Readonly<Record<CueId, readonly Tone[]>> = {
  "countdown-3": [{ hz: 660, at: 0, length: 0.09 }],
  "countdown-2": [{ hz: 660, at: 0, length: 0.09 }],
  "countdown-1": [{ hz: 660, at: 0, length: 0.09 }],
  halfway: [{ hz: 880, at: 0, length: 0.12 }],
  "last-set": [
    { hz: 880, at: 0, length: 0.1 },
    { hz: 880, at: 0.16, length: 0.1 },
  ],
  "phase-start": [{ hz: 1100, at: 0, length: 0.32 }],
  "rest-end": [
    { hz: 1100, at: 0, length: 0.14 },
    { hz: 1100, at: 0.2, length: 0.28 },
  ],
  finished: [
    { hz: 660, at: 0, length: 0.16 },
    { hz: 880, at: 0.2, length: 0.16 },
    { hz: 1320, at: 0.4, length: 0.4 },
  ],
};

const VIBRATION: Readonly<Record<CueId, readonly number[]>> = {
  "countdown-3": [40],
  "countdown-2": [40],
  "countdown-1": [40],
  halfway: [120],
  "last-set": [100, 80, 100],
  "phase-start": [260],
  "rest-end": [140, 80, 260],
  finished: [200, 100, 200, 100, 500],
};

/** One beep is never louder than this share of full scale, so even «high» stays comfortable. */
const MASTER_GAIN = 0.3;

type AudioContextClass = typeof AudioContext;

function audioClass(): AudioContextClass | null {
  const w = globalThis as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export interface CuePlayer {
  /** To be called from a tap: browsers only allow sound after a gesture. */
  unlock(): void;
  /** Plays the cues that fell in one moment, with the person's choices. `say` gives the words of a cue (null: silent). */
  play(cues: readonly Cue[], signals: Signals, say: (cue: Cue) => string | null, language: string): void;
  close(): void;
}

export function createCuePlayer(): CuePlayer {
  let context: AudioContext | null = null;

  function audio(): AudioContext | null {
    if (context !== null) return context;
    const Ctor = audioClass();
    if (Ctor === null) return null;
    try {
      context = new Ctor();
    } catch {
      context = null;
    }
    return context;
  }

  function beep(id: CueId, volume: number): void {
    const ctx = audio();
    if (ctx === null) return;
    try {
      if (ctx.state === "suspended") void ctx.resume();
      const start = ctx.currentTime;
      for (const tone of TONES[id]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const from = start + tone.at;
        const to = from + tone.length;
        osc.type = "sine";
        osc.frequency.value = tone.hz;
        // A short rise and fall: no click at the edges.
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(volume * MASTER_GAIN, from + 0.01);
        gain.gain.linearRampToValueAtTime(0, to);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(from);
        osc.stop(to + 0.02);
      }
    } catch {
      // No sound this time.
    }
  }

  function vibrate(id: CueId): void {
    try {
      if (typeof navigator.vibrate === "function") navigator.vibrate([...VIBRATION[id]]);
    } catch {
      // Not available here.
    }
  }

  function speak(texts: readonly string[], volume: number, language: string): void {
    try {
      const synth = globalThis.speechSynthesis as SpeechSynthesis | undefined;
      if (synth === undefined || typeof SpeechSynthesisUtterance === "undefined") return;
      // What was still being said is out of date: the newest cue wins.
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(texts.join(". "));
      utterance.lang = language;
      utterance.volume = volume;
      synth.speak(utterance);
    } catch {
      // No voice this time.
    }
  }

  return {
    unlock() {
      const ctx = audio();
      try {
        if (ctx !== null && ctx.state === "suspended") void ctx.resume();
      } catch {
        // Sound stays locked until the next tap.
      }
    },
    play(cues, signals, say, language) {
      const ids = new Set<CueId>();
      for (const cue of cues) if (cue.kind === "sound") ids.add(cue.id);
      const top = [...ids].sort((a, b) => PRIORITY[b] - PRIORITY[a])[0];
      if (top !== undefined) {
        if (signals.sound) beep(top, signals.soundVolume);
        if (signals.vibration) vibrate(top);
      }
      if (signals.voice) {
        const words: string[] = [];
        for (const cue of cues) {
          if (cue.kind !== "voice") continue;
          const text = say(cue);
          if (text !== null && text !== "" && !words.includes(text)) words.push(text);
        }
        if (words.length > 0) speak(words, signals.voiceVolume, language);
      }
    },
    close() {
      try {
        void context?.close();
      } catch {
        // Closed already.
      }
      context = null;
    },
  };
}
