import { progressPhotoFromData, type StoredRecord } from "@sinew/data";
import type { IsoDate, PhotoView, ProgressPhoto } from "@sinew/domain";

export const PROGRESS_PHOTOS = "progress_photos";
export const PHOTOS_PATH = "/progress/photos";

export interface ReadPhotos {
  /** Newest day first; within a day, the latest thumbnail first. */
  readonly photos: readonly ProgressPhoto[];
  /** Records that did not pass the bridge: counted and shown, never silently dropped. */
  readonly rejected: number;
}

export function readPhotos(records: readonly StoredRecord[]): ReadPhotos {
  const photos: ProgressPhoto[] = [];
  let rejected = 0;
  for (const record of records) {
    const made = progressPhotoFromData(record.data);
    if (made.ok) photos.push(made.value);
    else rejected += 1;
  }
  photos.sort((a, b) => (a.day === b.day ? b.updatedAt - a.updatedAt : a.day < b.day ? 1 : -1));
  return { photos, rejected };
}

export interface MonthGroup {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly photos: readonly ProgressPhoto[];
}

/** Photos (already newest first) grouped by calendar month, newest month first. */
export function groupByMonth(photos: readonly ProgressPhoto[]): readonly MonthGroup[] {
  const groups: { month: string; photos: ProgressPhoto[] }[] = [];
  for (const photo of photos) {
    const month = photo.day.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.photos.push(photo);
    else groups.push({ month, photos: [photo] });
  }
  return groups;
}

export interface Pair {
  readonly before: ProgressPhoto;
  readonly after: ProgressPhoto;
}

const VIEW_ORDER: readonly PhotoView[] = ["front", "side", "back", "other"];

/** The default comparison: the oldest and the newest photo of one view (the view with the most photos wins, ties go to front, side, back). */
export function defaultPair(photos: readonly ProgressPhoto[]): Pair | null {
  let best: readonly ProgressPhoto[] = [];
  for (const view of VIEW_ORDER) {
    const ofView = photos.filter((p) => p.view === view);
    if (ofView.length > best.length) best = ofView;
  }
  const before = best.at(-1);
  const after = best[0];
  return best.length < 2 || before === undefined || after === undefined ? null : { before, after };
}

/** Whole days between two calendar days (UTC arithmetic: the time zone cannot move it). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const ms = (day: IsoDate): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}
