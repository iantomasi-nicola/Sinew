import { isIsoDate, type IsoDate, type PhotoView } from "@sinew/domain";
import { legacyRecordId, pathKey } from "./legacy-ids";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { dayOf, entriesOf, field, isObj, listOf, textOf } from "./legacy-read";

/**
 * Progress photos of the old Engine. FORMAT VERIFIED on the Engine source (read-only, 12/11/2026; see docs/ENGINE_MIGRATION.md):
 *  - `body.photos` is a list of `{ id, date: "YYYY-MM-DD", pose: "front"|"side"|"back", w: kg|null, cloud?: "<uid>/<id>.jpg" }`;
 *    `w` (the weight on that day) is not read: the weigh-in has its own record; `cloud` is only the path in Engine's private
 *    Supabase bucket «progress» and is never read nor written anywhere;
 *  - `photos` (top level, present ONLY when the backup was exported with «Include progress photos», off by default) is an object
 *    `{ [id]: "data:image/(jpeg|png|webp);base64,..." }`: the key is the `id` of the entry in `body.photos`.
 * An entry of `body.photos` whose image is not in `photos` is quarantined: the picture lives on the Engine device (and in its
 * cloud, which Engine itself downloads when it makes a backup with the option on), so the fix is a new export, never a read of
 * the old Supabase.
 *
 * Besides that exact shape, the reader still accepts the variants it was written for (a tolerance, not a specification):
 * keys that carry the day (and view) like `2026-10-01_front`, entries that are objects with the image in
 * `data`/`dataUrl`/`img`/`image`/`src`/`b64` and `d|date|day`, `v|view|pose|type|kind`, and objects keyed by view.
 * Views: front/side/back (also `fronte`, `lato`, `retro`, `f`, `s`, `b`); anything else is `other`.
 * The image never goes into a quarantine payload or a report: only its day, view and size.
 */

export interface LegacyPhotoSource {
  /** Deterministic id of the future `progress_photos` record. */
  readonly id: string;
  readonly legacyPath: string;
  readonly day: IsoDate;
  readonly view: PhotoView;
  /** The image as a `data:` URL, still undecoded. Kept by reference, never copied or logged. */
  readonly dataUrl: string;
}

/** Largest image text accepted (characters): about 30 MB of picture. A bigger one is quarantined, not decoded. */
export const MAX_LEGACY_PHOTO_CHARS = 40_000_000;

const IMAGE_FIELDS = ["data", "dataUrl", "dataurl", "img", "image", "src", "b64", "url"] as const;
const DAY_FIELDS = ["d", "date", "day"] as const;
const VIEW_FIELDS = ["v", "view", "pose", "type", "kind", "angle"] as const;
const REF_FIELDS = ["id", "key", "path", "name"] as const;
const VIEW_WORDS: ReadonlyMap<string, PhotoView> = new Map<string, PhotoView>([
  ["front", "front"], ["fronte", "front"], ["f", "front"],
  ["side", "side"], ["lato", "side"], ["s", "side"],
  ["back", "back"], ["retro", "back"], ["b", "back"],
  ["other", "other"],
]);
const DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp|gif|heic|heif);base64,/i;

const isImageText = (v: unknown): v is string => typeof v === "string" && DATA_URL.test(v.slice(0, 40));
const viewOf = (v: unknown): PhotoView | null => (typeof v === "string" ? VIEW_WORDS.get(v.trim().toLowerCase()) ?? null : null);

interface Candidate {
  readonly key: string;
  readonly day: IsoDate | null;
  readonly view: PhotoView | null;
  readonly image: string | null;
  readonly refs: readonly string[];
}

function fromKey(key: string): { day: IsoDate | null; view: PhotoView | null } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[_\-:/.]?([A-Za-z]+))?/.exec(key);
  if (m === null || m[1] === undefined) return { day: null, view: null };
  return { day: isIsoDate(m[1]) ? m[1] : null, view: m[2] === undefined ? null : viewOf(m[2]) };
}

function firstText(o: Readonly<Record<string, unknown>>, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = textOf(field(o, k));
    if (v !== null && v !== "") return v;
  }
  return null;
}

function candidate(key: string, entry: unknown, inherited: { day: IsoDate | null; view: PhotoView | null }): Candidate {
  if (typeof entry === "string") return { key, day: inherited.day, view: inherited.view, image: isImageText(entry) ? entry : null, refs: [key] };
  if (!isObj(entry)) return { key, day: inherited.day, view: inherited.view, image: null, refs: [key] };
  const imageText = firstText(entry, IMAGE_FIELDS);
  const dayText = firstText(entry, DAY_FIELDS);
  const viewText = firstText(entry, VIEW_FIELDS);
  const refs = [key, ...REF_FIELDS.map((k) => textOf(field(entry, k))).filter((x): x is string => x !== null && x !== "")];
  return {
    key,
    day: (dayText === null ? null : dayOf(dayText.slice(0, 10))) ?? inherited.day,
    view: (viewText === null ? null : viewOf(viewText)) ?? inherited.view,
    image: imageText !== null && isImageText(imageText) ? imageText : null,
    refs,
  };
}

/** An object keyed by view (`{ front, side, back }`) rather than being one photo itself. */
function isViewMap(entry: unknown): entry is Readonly<Record<string, unknown>> {
  if (!isObj(entry)) return false;
  const keys = Object.keys(entry);
  return keys.length > 0 && keys.every((k) => VIEW_WORDS.has(k.toLowerCase())) && keys.some((k) => isImageText(field(entry, k)) || isObj(field(entry, k)));
}

const sizeOf = (c: Candidate): { chars: number | null } => ({ chars: c.image === null ? null : c.image.length });

export function importPhotos(b: LegacyPlanBuilder, photos: unknown, bodyPhotos: unknown): void {
  const candidates: Candidate[] = [];
  for (const [key, entry] of entriesOf(photos)) {
    const base = fromKey(key);
    if (isViewMap(entry)) {
      for (const [v, inner] of entriesOf(entry)) candidates.push(candidate(`${key}/${v}`, inner, { day: base.day, view: viewOf(v) }));
    } else if (Array.isArray(entry)) {
      entry.forEach((inner, i) => candidates.push(candidate(`${key}/${i}`, inner, base)));
    } else candidates.push(candidate(key, entry, base));
  }

  // The metadata list of `body.photos` completes the images of `photos`, or carries its own.
  const byRef = new Map<string, number>();
  candidates.forEach((c, i) => {
    for (const r of c.refs) if (!byRef.has(r)) byRef.set(r, i);
  });
  listOf(bodyPhotos).forEach((entry, i) => {
    const c = candidate(`body/photos/${i}`, entry, { day: null, view: null });
    const at = c.refs.map((r) => byRef.get(r)).find((x): x is number => x !== undefined);
    if (c.image !== null) {
      candidates.push(c);
    } else if (at !== undefined) {
      const base = candidates[at];
      if (base !== undefined) candidates[at] = { ...base, day: base.day ?? c.day, view: base.view ?? c.view };
    } else if (isObj(entry)) {
      b.quarantined(`body/photos/${i}`, "progress photo whose image is not in the file (the backup was exported without «Include progress photos»): the importer does not read the old Supabase", { day: c.day, view: c.view });
    } else b.quarantined(`body/photos/${i}`, "progress photo entry that is not an object: nothing to read", { type: Array.isArray(entry) ? "list" : typeof entry });
  });

  const seen = new Map<string, number>();
  for (const c of candidates) {
    const path = `photos/${pathKey(c.key, 80)}`;
    if (c.image === null) {
      b.quarantined(path, "progress photo with no readable image (expected a data:image/...;base64 text)", { day: c.day, view: c.view, ...sizeOf(c) });
    } else if (c.image.length > MAX_LEGACY_PHOTO_CHARS) {
      b.quarantined(path, "progress photo too large to read on this device", { day: c.day, view: c.view, ...sizeOf(c) });
    } else if (c.day === null) {
      b.quarantined(path, "progress photo without a calendar day", { view: c.view, ...sizeOf(c) });
    } else {
      const view = c.view ?? "other";
      if (c.view === null) b.warn(path, "progress photo without a known view: kept as «other»");
      const slot = `${c.day}/${view}`;
      const n = (seen.get(slot) ?? 0) + 1;
      seen.set(slot, n);
      b.addPhoto({ id: legacyRecordId("progress_photos", `progress_photos/${slot}${n === 1 ? "" : `~${n}`}`), legacyPath: path, day: c.day, view, dataUrl: c.image });
    }
  }
}
