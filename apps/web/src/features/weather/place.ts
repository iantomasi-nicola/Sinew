import { roundCoordinate, validLatitude, validLongitude } from "@sinew/domain";
import { z } from "zod";

/*
  The place the forecast is for. It lives ONLY in this browser (localStorage, read through Zod, every access in try/catch): it is not
  a synced record, not in the outbox, not in a backup, not in an export. The coordinates are kept already rounded to two decimals.
  Forgetting the place removes it.
*/

const KEY = "sinew.weather.place";

const PlaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  latitude: z.number().refine(validLatitude),
  longitude: z.number().refine(validLongitude),
  /** `device` when the position came from the browser's location permission, `search` when the person picked a name. */
  from: z.enum(["device", "search"]),
});
export type Place = z.infer<typeof PlaceSchema>;

export function readPlace(): Place | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed = PlaceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function savePlace(place: Place): boolean {
  const rounded: Place = { ...place, latitude: roundCoordinate(place.latitude), longitude: roundCoordinate(place.longitude) };
  if (!PlaceSchema.safeParse(rounded).success) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(rounded));
    return true;
  } catch {
    return false;
  }
}

export function forgetPlace(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to remove.
  }
}

export type PositionError = "denied" | "unavailable" | "timeout" | "unsupported";

/** Asks the browser for the position. Only ever called from a tap; the browser shows its own permission question. */
export function askPosition(): Promise<{ readonly ok: true; readonly latitude: number; readonly longitude: number } | { readonly ok: false; readonly error: PositionError }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || navigator.geolocation === undefined) return resolve({ ok: false, error: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ ok: true, latitude: p.coords.latitude, longitude: p.coords.longitude }),
      (e) => resolve({ ok: false, error: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable" }),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  });
}
