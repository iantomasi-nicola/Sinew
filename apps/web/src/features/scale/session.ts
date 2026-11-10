import { groupWeighings, parseS400Frame, type S400Error, type TimedReading, type Weighing } from "@sinew/domain";
import type { Advertisement } from "./ble";
import type { ScaleSecrets } from "./credentials";

/*
  What the screen knows about one listening, as plain data and pure functions: frames in, a weighing out. Nothing here reads
  the clock, the radio or the store. Values stay as the scale broadcast them (no correction, nothing averaged).
*/

/** Frames closer than this belong to one weighing (the scale repeats them for a few seconds and sends the 250 kHz one apart). */
export const WEIGHING_GAP_MS = 15_000;
const KEEP_READINGS = 200;

export type FrameFailure = "needs-key" | "needs-mac" | "wrong-secrets" | "unsupported" | "unreadable";

export type Session = Readonly<{
  readings: readonly TimedReading[];
  /** Why the latest frame could not be read; cleared by the next frame that could. */
  failure: FrameFailure | null;
}>;

export const EMPTY_SESSION: Session = { readings: [], failure: null };

function failureOf(error: S400Error): FrameFailure {
  switch (error) {
    case "needs-key":
      return "needs-key";
    case "needs-mac":
      return "needs-mac";
    case "bad-tag":
      return "wrong-secrets";
    case "unsupported-version":
      return "unsupported";
    default:
      return "unreadable";
  }
}

export function ingest(session: Session, ad: Advertisement, secrets: ScaleSecrets): Session {
  const parsed = parseS400Frame(ad.data, { ...(secrets.key === null ? {} : { key: secrets.key }), ...(secrets.mac === null ? {} : { mac: secrets.mac }) });
  if (!parsed.ok) return { readings: session.readings, failure: failureOf(parsed.error) };
  const reading = parsed.value.reading;
  if (reading === undefined) return { readings: session.readings, failure: null };
  return { readings: [...session.readings, { atMs: ad.atMs, reading }].slice(-KEEP_READINGS), failure: null };
}

/** The latest weighing that has a weight; `null` while the scale has sent none. */
export function currentWeighing(session: Session): Weighing | null {
  const grouped = groupWeighings(session.readings, WEIGHING_GAP_MS);
  if (!grouped.ok) return null;
  return grouped.value.filter((w) => w.weightKg !== undefined).at(-1) ?? null;
}
