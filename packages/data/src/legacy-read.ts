import { err, isIsoDate, ok, type IsoDate, type Result } from "@sinew/domain";

/**
 * Tolerant readers for the old Engine's JSON. Nothing here trusts its input: every value arrives as
 * `unknown` and leaves as a typed value or `null`. Keys from the file are only ever used as strings in
 * paths and in `Map`s, never as property names of an object we build, so `__proto__` and friends are inert.
 */

export type Obj = Readonly<Record<string, unknown>>;

export const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

/** Own enumerable entries of a plain object; nothing for anything else. */
export const entriesOf = (value: unknown): readonly (readonly [string, unknown])[] => (isObj(value) ? Object.keys(value).map((key) => [key, value[key]] as const) : []);

/** `field` of a value that may not be an object at all. */
export const sub = (value: unknown, key: string): unknown => (isObj(value) ? field(value, key) : undefined);

export const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** The value of an own key, or `undefined`: an inherited `constructor` or `__proto__` is never read. */
export const field = (o: Obj, key: string): unknown => (Object.hasOwn(o, key) ? o[key] : undefined);

/**
 * A number as the old Engine stored it: a finite number, or a numeric text («5,5» is 5.5, as the old
 * `normalizeRecords` read it). Missing, empty and non-numeric values are `null` (unknown), never 0.
 */
export function numberOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The old Engine's own rule for ids (`safeId`): letters, digits, `_ . -`, 1 to 80 characters, never `__proto__`. */
export const isLegacyId = (value: unknown): value is string => typeof value === "string" && /^[\w.-]{1,80}$/.test(value) && value !== "__proto__";

export const dayOf = (value: unknown): IsoDate | null => (typeof value === "string" && isIsoDate(value) ? value : null);

// ---------------------------------------------------------------- the file

/** The highest backup format the old Engine wrote (`BK_VERSION`); a newer file is not read. */
export const LEGACY_BACKUP_MAX_VERSION = 3;

/** The parts of the old state (`S` in `source/engine.html`), each still unchecked. */
export const LEGACY_PARTS = ["settings", "foods", "recipes", "days", "logm", "train", "body", "shop", "photos"] as const;
export type LegacyPart = (typeof LEGACY_PARTS)[number];

export interface LegacyState {
  readonly app: string | null;
  readonly version: number | null;
  /** The export time of the file (ISO text), when it says. */
  readonly exported: string | null;
  readonly parts: ReadonlyMap<LegacyPart, unknown>;
  /** Top-level keys this importer does not know, kept to be quarantined. */
  readonly unknown: readonly (readonly [string, unknown])[];
}

export type LegacyFileError =
  | { readonly code: "malformed-json"; readonly reason: string }
  | { readonly code: "not-engine"; readonly reason: string }
  | { readonly code: "unsupported-version"; readonly reason: string };

/** Keys of the backup envelope and of the device copy that are not data. */
const ENVELOPE_KEYS = new Set(["app", "version", "exported", "queue"]);

const isPart = (key: string): key is LegacyPart => (LEGACY_PARTS as readonly string[]).includes(key);

/**
 * One row of the old Supabase table `engine_docs` (`path`, `data`): `settings`, `shop`, `body`, `train`
 * are single documents, `lib/<kind>/<id>` are the members of `foods`, `recipes`, `days` and `logm`.
 */
function fromDocs(rows: readonly unknown[]): Result<Record<string, unknown>, LegacyFileError> {
  const state = new Map<string, unknown>();
  const collections = new Map<string, Map<string, unknown>>();
  for (const row of rows) {
    if (!isObj(row)) return err({ code: "not-engine", reason: "a row of engine_docs is not an object" });
    const path = textOf(field(row, "path"));
    if (path === null) return err({ code: "not-engine", reason: "a row of engine_docs has no path" });
    const parts = path.split("/");
    if (parts[0] === "lib" && parts.length >= 3) {
      const kind = parts[1] ?? "";
      const members = collections.get(kind) ?? new Map<string, unknown>();
      members.set(parts.slice(2).join("/"), field(row, "data"));
      collections.set(kind, members);
    } else state.set(path, field(row, "data"));
  }
  // Rebuilt with defineProperty-like semantics (fromEntries): a hostile key cannot reach a prototype.
  const out = Object.fromEntries([...state.entries(), ...[...collections.entries()].map(([kind, members]) => [kind, Object.fromEntries(members)] as const)]);
  return ok(out);
}

/**
 * Recognise what the old Engine produced: a backup file (`{ app: "Engine" | "Fuel", version, exported, … }`),
 * its device copy (`localStorage["fuelplanner.v1"]`, no envelope), or the rows of `engine_docs`.
 * Text is parsed first. Only the shape of the envelope is checked here; the parts are read later.
 */
export function readLegacyState(raw: unknown): Result<LegacyState, LegacyFileError> {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw) as unknown;
    } catch (cause) {
      return err({ code: "malformed-json", reason: cause instanceof Error ? cause.message : "not valid JSON" });
    }
  }
  if (Array.isArray(value)) {
    const assembled = fromDocs(value);
    if (!assembled.ok) return assembled;
    value = assembled.value;
  }
  if (!isObj(value)) return err({ code: "not-engine", reason: "not an object" });
  const app = textOf(field(value, "app"));
  const rawVersion = field(value, "version");
  if (rawVersion !== undefined && (typeof rawVersion !== "number" || !Number.isInteger(rawVersion))) {
    return err({ code: "unsupported-version", reason: `version ${String(rawVersion).slice(0, 16)} is not a whole number` });
  }
  const version = rawVersion === undefined ? null : rawVersion;
  if (version !== null && version > LEGACY_BACKUP_MAX_VERSION) {
    return err({ code: "unsupported-version", reason: `version ${version}: this importer reads up to ${LEGACY_BACKUP_MAX_VERSION}` });
  }
  const parts = new Map<LegacyPart, unknown>();
  const unknown: (readonly [string, unknown])[] = [];
  for (const [key, part] of entriesOf(value)) {
    if (isPart(key)) parts.set(key, part);
    else if (!ENVELOPE_KEYS.has(key)) unknown.push([key, part]);
  }
  if (app !== "Engine" && app !== "Fuel" && parts.size === 0) return err({ code: "not-engine", reason: "no part of an Engine backup is in it" });
  return ok({ app, version, exported: textOf(field(value, "exported")), parts, unknown });
}
