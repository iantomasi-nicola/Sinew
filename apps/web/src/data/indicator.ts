import type { AppDataState } from "./AppData";
import type { SyncSnapshot } from "./types";

/** What the «data safe» indicator says. */
export type IndicatorKind = "loading" | "local" | "link" | "volatile" | "syncing" | "safe" | "pending" | "offline" | "error" | "failed";

/** How much attention the state asks for; the colour follows it, and the words always say the same thing. */
export type IndicatorTone = "neutral" | "good" | "warn" | "error";

export const INDICATOR_TONE: Readonly<Record<IndicatorKind, IndicatorTone>> = {
  loading: "neutral",
  local: "neutral",
  link: "warn",
  volatile: "warn",
  syncing: "neutral",
  safe: "good",
  pending: "warn",
  offline: "warn",
  error: "error",
  failed: "error",
};

/** One answer for the shell, from the data layer's state. Pure: the same inputs always give the same kind. */
export function indicatorKind(state: AppDataState, snapshot: SyncSnapshot | null): IndicatorKind {
  if (state.phase === "loading") return "loading";
  if (state.phase === "failed" || snapshot === null) return "failed";
  const { engine } = snapshot;
  const linked = snapshot.link === "linked" || snapshot.link === "synced";
  const safe = linked && engine !== null && engine.state === "idle" && engine.pending === 0 && engine.lastSyncedAt !== null;
  // Data that a reload would lose is the loudest thing to say, unless the cloud already holds it.
  if (!state.runtime.durable && !safe) return "volatile";
  if (snapshot.auth === "checking") return "loading";
  if (!snapshot.configured || snapshot.auth === "signed-out") return "local";
  if (!linked) return "link";
  if (engine === null) return "syncing";
  switch (engine.state) {
    case "syncing":
      return "syncing";
    case "offline":
      return "offline";
    case "error":
      return "error";
    case "idle":
      if (engine.pending > 0) return "pending";
      return engine.lastSyncedAt === null ? "syncing" : "safe";
  }
}
