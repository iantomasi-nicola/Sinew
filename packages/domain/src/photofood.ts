import { AISLES, type Aisle, type FoodInput, type FoodSource } from "./food";
import { NUTRIENT_KEYS, type NutrientKey } from "./nutrition";
import { kcalFromKj, normalizeBarcode, normalizeName, type BarcodeError } from "./offmap";
import {
  acceptProposals,
  createAiOrigin,
  FOOD_FILL_FIELDS,
  isAiConfidence,
  oneLineText,
  proposalId,
  proposeFoodFill,
  type AiConfidence,
  type AiNote,
  type AiOrigin,
  type FieldChange,
  type FoodCorrections,
  type FoodFill,
  type FoodFillField,
  type FoodFillKey,
  type FoodFillProposal,
  type Proposal,
  type ProposalConflict,
  type ProposalError,
  type ProposalSubject,
} from "./proposal";
import { err, ok, type Result } from "./result";

/**
 * Edit food from photos of the product (SNW-296), the pure part. A model with vision looks at one or more photos
 * (front, back) and says, FIELD BY FIELD, what it READ on the pack and what it only ESTIMATED because it is not
 * visible. Here: the code a scanner gives becomes a GTIN; the readings of several photos are merged without choosing
 * silently between two different values; the result becomes proposals for the review screen, each with its origin
 * (`label` = read from the photo, to verify; `ai-estimate` = estimated; `scanner` = decoded on the device). Nothing here
 * sees an image, the network or a key.
 */

// ---------------------------------------------------------------- the code a scanner gives

export type ScanError = "empty" | "not-a-code" | BarcodeError;

const MAX_SCAN_TEXT = 2_048;
const GTIN_LENGTHS: readonly number[] = [8, 12, 13, 14];
const GTIN_PARAMS: readonly string[] = ["gtin", "ean", "ean13", "ean8", "upc", "barcode"];
/** A symbology identifier some scanners put in front of the text (`]d2` Data Matrix, `]Q3` QR, `]C1` GS1-128, `]e0` DataBar). */
const SYMBOLOGY_ID = /^\][A-Za-z]\d/;
const GS = "\u001d";

/** UPC-E (8 digits: number system, six digits, check digit) written out as the UPC-A it stands for. */
function upcEToUpcA(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [a, b, c, d, e, f] = code.slice(1, 7);
  const ns = code.charAt(0);
  const check = code.charAt(7);
  let body: string;
  if (f === "0" || f === "1" || f === "2") body = `${a}${b}${f}0000${c}${d}${e}`;
  else if (f === "3") body = `${a}${b}${c}00000${d}${e}`;
  else if (f === "4") body = `${a}${b}${c}${d}00000${e}`;
  else body = `${a}${b}${c}${d}${e}0000${f}`;
  return `${ns}${body}${check}`;
}

/** The digits of a GTIN as one spelling (`normalizeBarcode`): only the lengths of a GTIN, with a right check digit. */
function gtinOf(digits: string): Result<string, ScanError> {
  if (!GTIN_LENGTHS.includes(digits.length)) return err("bad-length");
  return normalizeBarcode(digits);
}

/** The GTIN inside a web address: GS1 Digital Link (`…/01/<gtin>/…`) or a `gtin`/`ean`/`barcode` parameter. */
function gtinInUrl(url: string): string | null {
  const withoutFragment = url.split("#")[0] ?? "";
  const queryAt = withoutFragment.indexOf("?");
  const address = queryAt < 0 ? withoutFragment : withoutFragment.slice(0, queryAt);
  const query = queryAt < 0 ? "" : withoutFragment.slice(queryAt + 1);
  const segments = address.replace(/^https?:\/\/[^/]*/i, "").split("/").filter((s) => s !== "");
  for (let i = 0; i < segments.length - 1; i++) {
    const key = (segments[i] ?? "").toLowerCase();
    const next = segments[i + 1] ?? "";
    if ((key === "01" || key === "gtin") && /^\d+$/.test(next)) return next;
  }
  for (const pair of query.split("&")) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    const value = pair.slice(at + 1);
    if (GTIN_PARAMS.includes(pair.slice(0, at).toLowerCase()) && /^\d+$/.test(value)) return value;
  }
  return null;
}

/**
 * What a scanner read, reduced to a valid GTIN (EAN-8, EAN-13, or a GTIN-14 that does not start with 0): plain digits
 * (spaces and hyphens ignored), UPC-A, ITF-14, UPC-E when the scanner says so (`format` "upc_e"), a GS1 element string
 * with `(01)` or a symbology identifier, a GS1 Digital Link or another web address with a `gtin`/`ean`/`barcode`
 * parameter. Anything else is refused with its reason; a wrong check digit is never "fixed", and digits are never
 * picked out of free text.
 */
export function gtinFromScan(text: string, format?: string): Result<string, ScanError> {
  if (typeof text !== "string" || text.trim() === "") return err("empty");
  if (text.length > MAX_SCAN_TEXT) return err("not-a-code");
  const t = text.trim();
  if (/^https?:\/\//i.test(t)) {
    const inUrl = gtinInUrl(t);
    return inUrl === null ? err("not-a-code") : gtinOf(inUrl);
  }
  const element = /^\(01\)\s*(\d{14})(?:\(|$)/.exec(t);
  if (element !== null) return gtinOf(element[1] ?? "");
  if (SYMBOLOGY_ID.test(t) || t.includes(GS)) {
    const raw = /^01(\d{14})/.exec(t.replace(SYMBOLOGY_ID, ""));
    return raw === null ? err("not-a-code") : gtinOf(raw[1] ?? "");
  }
  const compact = t.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(compact)) return err("not-a-code");
  const kind = (format ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (kind === "upce" && compact.length === 8) {
    const upcA = upcEToUpcA(compact);
    return upcA === null ? err("not-a-code") : gtinOf(upcA);
  }
  return gtinOf(compact);
}

// ---------------------------------------------------------------- what the model saw

/** `read`: visible in a photo and copied from it. `estimated`: not visible, the model's estimate. A field it cannot tell is absent. */
export const READ_STATES = ["read", "estimated"] as const;
export type ReadState = (typeof READ_STATES)[number];

export type PhotoValue<T> = Readonly<{ value: T; state: ReadState }>;
type Slot<T> = PhotoValue<T> | null | undefined;

/** The nutrients of a label plus its energy in kJ (EU labels print both; kcal comes from kJ only when kcal is not readable). */
export const PHOTO_NUTRIENT_KEYS = [...NUTRIENT_KEYS, "kj"] as const;
export type PhotoNutrientKey = (typeof PHOTO_NUTRIENT_KEYS)[number];
export type PhotoNutrients = Readonly<{ [K in PhotoNutrientKey]?: Slot<number> }>;

/** The «per serving» column of a label: it becomes per 100 only with the serving size READ on the label, never an invented one. */
export type PhotoServing = Readonly<{ amount?: Slot<number>; values: PhotoNutrients }>;

/** What the model says it could see, as declared by the model. */
export type PhotoVisibility = Readonly<{
  nutritionTable?: "full" | "partial" | "absent" | null | undefined;
  barcode?: "readable" | "unreadable" | "absent" | null | undefined;
  front?: "visible" | "absent" | null | undefined;
}>;

/** One answer of the model about one or more photos of one product. Amounts in the basis unit (g or ml). */
export type PhotoReading = AiNote &
  Readonly<{
    name?: Slot<string>;
    brand?: Slot<string>;
    /** The code as the model read it (digits under the bars, or the text of a QR). */
    barcode?: Slot<string>;
    basis?: Slot<"g" | "ml">;
    packAmount?: Slot<number>;
    pieceAmount?: Slot<number>;
    per100?: PhotoNutrients | null | undefined;
    perServing?: PhotoServing | null | undefined;
    /** Never printed on a pack: always taken as an estimate, whatever state the model gives. */
    aisle?: Slot<Aisle>;
    visibility?: PhotoVisibility | null | undefined;
  }>;

// ---------------------------------------------------------------- warnings and conflicts

export type PhotoWarningCode =
  /** Per-serving values without a serving size read on the label: not converted, left out. */
  | "serving-size-not-read"
  /** Values said to be read while the model says the nutrition table is not visible: taken as estimated. */
  | "read-without-table"
  /** A barcode said to be read while the model says no barcode is visible: taken as estimated. */
  | "barcode-read-without-barcode"
  /** The model's barcode has a wrong check digit or is not a GTIN: dropped. */
  | "barcode-invalid"
  /** The model only guessed the barcode: a code is never estimated, dropped. */
  | "barcode-not-read"
  /** The model read another code than the one decoded on the device: the device wins. */
  | "barcode-differs-from-scan"
  /** The code of the photos is not the code of the food being edited: maybe another product; not proposed. */
  | "barcode-differs-from-food"
  /** kcal and kJ read on the label do not agree. */
  | "energy-mismatch"
  | "sugars-exceed-carbs"
  | "saturated-exceeds-fat"
  /** The label is per 100 ml and the food per 100 g (or the opposite) and the food already has values: values not proposed. */
  | "basis-differs";

export type PhotoWarning = Readonly<{ code: PhotoWarningCode; field: string | null }>;

/** Fields of a food that photos can tell about. */
export type PhotoField = NutrientKey | "name" | "brand" | "barcode" | "basis" | "packSize" | "pieceSize" | "aisle";
type MergeField = PhotoNutrientKey | "name" | "brand" | "barcode" | "basis" | "packSize" | "pieceSize" | "aisle";

/** Two photos gave different values for the same field with the same state: shown to the user, never chosen silently. */
export type PhotoConflict = Readonly<{ field: MergeField; state: ReadState; values: readonly (string | number)[] }>;

// ---------------------------------------------------------------- merging the photos

type Candidate = { value: string | number; state: ReadState; fromServing: boolean };
type FlatReading = Partial<Record<MergeField, Candidate>>;

const roundTo = (value: number, digits: number): number => Number(value.toFixed(digits));
const distance = (a: number, b: number): number => (a > b ? a - b : b - a);
const isSlot = (v: unknown): v is PhotoValue<unknown> =>
  typeof v === "object" && v !== null && (READ_STATES as readonly unknown[]).includes((v as { state?: unknown }).state);

function candidateOf<T extends string | number>(slot: Slot<T>, fromServing = false): Candidate | null {
  if (!isSlot(slot)) return null;
  const { value } = slot;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  return { value, state: slot.state, fromServing };
}

/** One reading as plain fields: per serving turned into per 100 where the serving size was read, contradictions downgraded. */
function flatten(reading: PhotoReading, warnings: PhotoWarning[]): FlatReading {
  const flat: FlatReading = {};
  const visibility = reading.visibility ?? {};
  const noTable = visibility.nutritionTable === "absent";
  const put = (field: MergeField, c: Candidate | null): void => { if (c !== null) flat[field] = c; };
  put("name", candidateOf(reading.name));
  put("brand", candidateOf(reading.brand));
  const code = candidateOf(reading.barcode);
  if (code !== null && code.state === "read" && visibility.barcode === "absent") {
    warnings.push({ code: "barcode-read-without-barcode", field: "barcode" });
    code.state = "estimated";
  }
  put("barcode", code);
  const basis = candidateOf(reading.basis);
  put("basis", basis !== null && (basis.value === "g" || basis.value === "ml") ? basis : null);
  put("packSize", candidateOf(reading.packAmount));
  put("pieceSize", candidateOf(reading.pieceAmount));
  const aisle = candidateOf(reading.aisle);
  if (aisle !== null && (AISLES as readonly unknown[]).includes(aisle.value)) put("aisle", { ...aisle, state: "estimated" });

  const serving = reading.perServing ?? null;
  const size = serving === null ? null : candidateOf(serving.amount);
  const servingOk = size !== null && size.state === "read" && typeof size.value === "number" && size.value > 0;
  let servingDropped = false;
  let downgraded = false;
  for (const key of PHOTO_NUTRIENT_KEYS) {
    let c = candidateOf(reading.per100?.[key]);
    const perServing = serving === null ? null : candidateOf(serving.values[key]);
    if (perServing !== null && typeof perServing.value === "number") {
      if (!servingOk) servingDropped = true;
      else if (c === null || (c.state === "estimated" && perServing.state === "read")) {
        const per100 = (perServing.value * 100) / (size.value as number);
        c = { value: roundTo(per100, key === "kcal" || key === "kj" ? 1 : 2), state: perServing.state, fromServing: true };
      }
    }
    if (c === null || typeof c.value !== "number") continue;
    if (noTable && c.state === "read") { c = { ...c, state: "estimated" }; downgraded = true; }
    flat[key] = c;
  }
  if (servingDropped) warnings.push({ code: "serving-size-not-read", field: null });
  if (downgraded) warnings.push({ code: "read-without-table", field: null });
  return flat;
}

const MERGE_FIELDS: readonly MergeField[] = ["name", "brand", "barcode", "basis", "packSize", "pieceSize", "aisle", ...PHOTO_NUTRIENT_KEYS];

/**
 * Whether two readings of a field are the same value: texts as a person compares them, codes as GTINs, numbers within
 * what label rounding and a per-serving conversion explain (1 % of the value, at least 1 kcal / 1 kJ or 0.1 g).
 */
function sameReading(field: MergeField, a: string | number, b: string | number): boolean {
  if (typeof a === "number" && typeof b === "number") {
    const floor = field === "kcal" || field === "kj" ? 1 : field === "packSize" || field === "pieceSize" ? 0 : 0.1;
    const relative = (a > b ? a : b) * 0.01;
    return distance(a, b) <= (relative > floor ? relative : floor);
  }
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (field === "barcode") {
    const ga = gtinFromScan(a);
    const gb = gtinFromScan(b);
    return ga.ok && gb.ok ? ga.value === gb.value : a.trim() === b.trim();
  }
  return normalizeName(a) === normalizeName(b);
}

const CONFIDENCE_RANK: Readonly<Record<AiConfidence, number>> = { low: 0, medium: 1, high: 2 };
const TABLE_RANK = { absent: 0, partial: 1, full: 2 } as const;
const BARCODE_RANK = { absent: 0, unreadable: 1, readable: 2 } as const;
const FRONT_RANK = { absent: 0, visible: 1 } as const;

function best<K extends string>(rank: Readonly<Record<K, number>>, values: readonly (K | null | undefined)[]): K | null {
  let out: K | null = null;
  for (const v of values) if (v !== null && v !== undefined && Object.hasOwn(rank, v) && (out === null || rank[v] > rank[out])) out = v;
  return out;
}

export type MergedPhotoReading = Readonly<{
  /** One value per field: `read` wins over `estimated`; fields in conflict are left out. Per serving already folded into per 100. */
  fields: Readonly<Partial<Record<MergeField, Readonly<Candidate>>>>;
  conflicts: readonly PhotoConflict[];
  warnings: readonly PhotoWarning[];
  /** The most each photo showed: the best seen across the photos. */
  visibility: Readonly<{ nutritionTable: "full" | "partial" | "absent" | null; barcode: "readable" | "unreadable" | "absent" | null; front: "visible" | "absent" | null }>;
  /** The lowest confidence any photo declared, and the first reason given. */
  confidence: AiConfidence | null;
  reason: string | null;
}>;

/**
 * The photos of one product read together. For each field a `read` value wins over an `estimated` one; two different
 * values with the same state (say 350 and 380 kcal both «read») are NOT chosen between: the field is left out and the
 * conflict is listed for the user. The same value seen twice (within label rounding) is one value.
 */
export function mergePhotoReadings(readings: readonly PhotoReading[]): MergedPhotoReading {
  const warnings: PhotoWarning[] = [];
  const flats = readings.map((r) => flatten(r, warnings));
  const fields: Partial<Record<MergeField, Readonly<Candidate>>> = {};
  const conflicts: PhotoConflict[] = [];
  for (const field of MERGE_FIELDS) {
    const all = flats.map((f) => f[field]).filter((c): c is Candidate => c !== undefined);
    if (all.length === 0) continue;
    const state: ReadState = all.some((c) => c.state === "read") ? "read" : "estimated";
    const top = all.filter((c) => c.state === state);
    const groups: Candidate[][] = [];
    for (const c of top) {
      const group = groups.find((g) => sameReading(field, (g[0] as Candidate).value, c.value));
      if (group === undefined) groups.push([c]);
      else group.push(c);
    }
    if (groups.length > 1) {
      conflicts.push(Object.freeze({ field, state, values: Object.freeze(groups.map((g) => (g[0] as Candidate).value)) }));
      continue;
    }
    const group = groups[0] ?? [];
    fields[field] = Object.freeze({ ...(group.find((c) => !c.fromServing) ?? (group[0] as Candidate)) });
  }
  const unique = (list: PhotoWarning[]): PhotoWarning[] => list.filter((w, i) => list.findIndex((o) => o.code === w.code && o.field === w.field) === i);
  const confidences = readings.map((r) => (isAiConfidence(r.confidence) ? r.confidence : null)).filter((c): c is AiConfidence => c !== null);
  const reasons = readings.map((r) => (typeof r.reason === "string" ? oneLineText(r.reason, 300) : "")).filter((t) => t !== "");
  return Object.freeze({
    fields: Object.freeze(fields),
    conflicts: Object.freeze(conflicts),
    warnings: Object.freeze(unique(warnings)),
    visibility: Object.freeze({
      nutritionTable: best(TABLE_RANK, readings.map((r) => r.visibility?.nutritionTable)),
      barcode: best(BARCODE_RANK, readings.map((r) => r.visibility?.barcode)),
      front: best(FRONT_RANK, readings.map((r) => r.visibility?.front)),
    }),
    confidence: confidences.reduce<AiConfidence | null>((low, c) => (low === null || CONFIDENCE_RANK[c] < CONFIDENCE_RANK[low] ? c : low), null),
    reason: reasons[0] ?? null,
  });
}

// ---------------------------------------------------------------- proposals

/** Where a proposed value comes from: read on the label (to verify), estimated by the model, or decoded on the device. */
export type PhotoSource = "label" | "ai-estimate" | "scanner";

export type PhotoValueProposal = FoodFillProposal & Readonly<{ source: PhotoSource }>;
export type PhotoIdentityField = "name" | "brand" | "barcode";
/** Name, brand and barcode: only ever a `fill` of an empty field. */
export type PhotoIdentityProposal = Proposal<PhotoIdentityField, string> & Readonly<{ source: PhotoSource }>;
export type PhotoFoodProposal = PhotoIdentityProposal | PhotoValueProposal;

export type PhotoFoodOptions = Readonly<{
  origin: AiOrigin;
  /** The code decoded ON THE DEVICE from the camera frames (scanner text): it always wins over the digits the model read. */
  scannedBarcode?: string | undefined;
  /** The format the scanner reported ("ean_13", "upc_e", …), needed to read a UPC-E. */
  scanFormat?: string | undefined;
}>;

export type PhotoFoodOutcome = Readonly<{
  /** Name, brand, barcode first, then the values in the order of `FOOD_FILL_FIELDS`. */
  proposals: readonly PhotoFoodProposal[];
  /** Fields the photos told about but the food already has (and no correction is due): left as they are. */
  kept: readonly PhotoField[];
  /** The food is new and empty, and the label is per 100 of the other unit: the basis changes with the first value accepted. */
  basis: Readonly<{ from: "g" | "ml"; to: "g" | "ml" }> | null;
  /** The code the proposals use, and who read it. */
  barcode: Readonly<{ value: string; from: "scanner" | "label" }> | null;
  /** kcal worked out from the kJ read on the label (no kcal readable). */
  derived: readonly "kcal-from-kj"[];
  /** Nutrients per 100 worked out from the per-serving column with the serving size read on the label. */
  fromServing: readonly NutrientKey[];
  merged: MergedPhotoReading;
  warnings: readonly PhotoWarning[];
}>;

const FILL_KEY_OF: Readonly<Record<FoodFillField, MergeField>> = Object.freeze({
  ...Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, k])),
  pieceSize: "pieceSize",
  packSize: "packSize",
  aisle: "aisle",
}) as Readonly<Record<FoodFillField, MergeField>>;
const ANSWER_KEY_OF = (field: FoodFillField): FoodFillKey => (field === "pieceSize" ? "pieceAmount" : field === "packSize" ? "packAmount" : field);
const CORRECTION_REASON = "Value read on the product label";
const MAX_NAME = 120;
const MAX_BRAND = 60;

const fail = (code: ProposalError["code"], field: string | null, message: string): Result<never, ProposalError> =>
  err({ code, field, message: field === null ? message : `${field}: ${message}` });

const hasBasisValues = (draft: FoodInput): boolean =>
  NUTRIENT_KEYS.some((k) => draft.per100[k] !== null && draft.per100[k] !== undefined) || (draft.pieceSize ?? null) !== null || (draft.packSize ?? null) !== null;

function currentNumber(draft: FoodInput, field: FoodFillField): number | null {
  if (field === "aisle") return null;
  if (field === "pieceSize" || field === "packSize") return draft[field]?.amount ?? null;
  return draft.per100[field] ?? null;
}

const textOf = (v: string | null | undefined): string => (typeof v === "string" ? v.trim() : "");

/**
 * Proposals for a food (saved, or a draft being edited) from the photos of the product. Values READ on the label
 * (`label`, never confirmed) fill empty fields and correct a value that differs beyond label rounding; ESTIMATED values
 * (`ai-estimate`) only fill empty fields. Name, brand and barcode only fill an EMPTY field. The code decoded on the
 * device wins over the one the model read; a code the model read with a wrong check digit, or only guessed, is dropped
 * with a warning. Every proposal starts selected except a correction of a value the user confirmed by hand. Values are
 * checked by the rules of a food (`proposeFoodFill`): an impossible value refuses the answer.
 */
export function proposeFoodFromPhotos(draft: FoodInput, readings: readonly PhotoReading[], options: PhotoFoodOptions): Result<PhotoFoodOutcome, ProposalError> {
  if (readings.length === 0) return fail("invalid-value", null, "no photo was read");
  if (draft.basis !== "g" && draft.basis !== "ml") return fail("invalid-value", "basis", "the basis must be g or ml");
  if (options.origin.source !== "ai-estimate") return fail("invalid-origin", "source", "an AI value is always an ai-estimate");
  const origin = createAiOrigin(options.origin.model, options.origin.at);
  if (!origin.ok) return origin;
  let scanned: string | null = null;
  if (options.scannedBarcode !== undefined) {
    const code = gtinFromScan(options.scannedBarcode, options.scanFormat);
    if (!code.ok) return fail("invalid-value", "barcode", "the scanned code is not a valid barcode");
    scanned = code.value;
  }
  const merged = mergePhotoReadings(readings);
  const f = merged.fields;
  const warnings: PhotoWarning[] = [...merged.warnings];
  const kept: PhotoField[] = [];
  const derived: "kcal-from-kj"[] = [];

  // the basis of the label against the basis of the food
  const readBasis = f.basis?.value === "ml" || f.basis?.value === "g" ? f.basis.value : null;
  let basis: PhotoFoodOutcome["basis"] = null;
  let valuesFit = true;
  if (readBasis !== null && readBasis !== draft.basis) {
    if (hasBasisValues(draft)) { valuesFit = false; warnings.push({ code: "basis-differs", field: "basis" }); }
    else basis = Object.freeze({ from: draft.basis, to: readBasis });
  }
  const target: FoodInput = basis === null ? draft : { ...draft, basis: basis.to };

  // the values: every value fills an empty field; a value READ corrects one that differs beyond label rounding
  const values: Partial<Record<MergeField, Candidate>> = { ...f };
  if (values.kcal === undefined && f.kj !== undefined && typeof f.kj.value === "number") {
    values.kcal = { value: kcalFromKj(f.kj.value), state: f.kj.state, fromServing: f.kj.fromServing };
    derived.push("kcal-from-kj");
  }
  const fill: Record<string, number | Aisle> = {};
  const corrections: Record<string, { value: number; reason: string }> = {};
  for (const field of FOOD_FILL_FIELDS) {
    if (!valuesFit && field !== "aisle") continue;
    const c = values[FILL_KEY_OF[field]];
    if (c === undefined) continue;
    const key = ANSWER_KEY_OF(field);
    fill[key] = c.value as number | Aisle;
    const current = currentNumber(target, field);
    if (c.state === "read" && typeof c.value === "number" && current !== null && !sameReading(FILL_KEY_OF[field], current, c.value)) {
      corrections[key] = { value: c.value, reason: CORRECTION_REASON };
    }
  }
  const proposed = proposeFoodFill(target, { fill: fill as FoodFill, corrections: corrections as FoodCorrections, confidence: merged.confidence, reason: merged.reason }, origin.value);
  if (!proposed.ok) return proposed;
  const sourceOf = (field: FoodFillField): PhotoSource => (field === "aisle" ? "ai-estimate" : values[FILL_KEY_OF[field]]?.state === "read" ? "label" : "ai-estimate");
  const valueProposals: PhotoValueProposal[] = proposed.value.proposals.map((p) => Object.freeze({ ...p, source: sourceOf(p.field) }) as PhotoValueProposal);
  kept.push(...proposed.value.kept);

  // name, brand, barcode: only to fill an empty field
  const subject: ProposalSubject = Object.freeze({ kind: "food", id: draft.id });
  const identity: PhotoIdentityProposal[] = [];
  const offer = (field: PhotoIdentityField, value: string, source: PhotoSource): void => {
    identity.push(Object.freeze({ id: proposalId(subject, field), subject, kind: "fill", preselected: true, field, current: null, proposed: value, origin: origin.value, confidence: merged.confidence, reason: merged.reason, source }));
  };
  for (const [field, max] of [["name", MAX_NAME], ["brand", MAX_BRAND]] as const) {
    const c = f[field];
    const text = c === undefined || typeof c.value !== "string" ? "" : oneLineText(c.value, max);
    if (text === "" || c === undefined) continue;
    if (textOf(draft[field]) !== "") kept.push(field);
    else offer(field, text, c.state === "read" ? "label" : "ai-estimate");
  }

  let barcode: PhotoFoodOutcome["barcode"] = null;
  const readCode = f.barcode;
  let fromModel: string | null = null;
  if (readCode !== undefined && typeof readCode.value === "string") {
    if (readCode.state === "estimated") warnings.push({ code: "barcode-not-read", field: "barcode" });
    else {
      const code = gtinFromScan(readCode.value);
      if (code.ok) fromModel = code.value;
      else warnings.push({ code: "barcode-invalid", field: "barcode" });
    }
  }
  if (scanned !== null) {
    barcode = Object.freeze({ value: scanned, from: "scanner" });
    if (fromModel !== null && fromModel !== scanned) warnings.push({ code: "barcode-differs-from-scan", field: "barcode" });
  } else if (fromModel !== null) barcode = Object.freeze({ value: fromModel, from: "label" });
  if (barcode !== null) {
    const own = textOf(draft.barcode);
    const ownCode = own === "" ? null : normalizeBarcode(own);
    if (own === "") offer("barcode", barcode.value, barcode.from === "scanner" ? "scanner" : "label");
    else if (ownCode !== null && ownCode.ok && ownCode.value === barcode.value) kept.push("barcode");
    else warnings.push({ code: "barcode-differs-from-food", field: "barcode" });
  }

  // label checks that need no formula: parts never exceed their whole, kcal and kJ agree
  const num = (k: MergeField): number | null => (typeof values[k]?.value === "number" ? (values[k]?.value as number) : null);
  const kcal = num("kcal");
  const kj = num("kj");
  if (kcal !== null && kj !== null && derived.length === 0) {
    const fromKj = kcalFromKj(kj);
    const tolerance = fromKj * 0.05 > 2 ? fromKj * 0.05 : 2;
    if (distance(kcal, fromKj) > tolerance) warnings.push({ code: "energy-mismatch", field: "kcal" });
  }
  const exceeds = (part: MergeField, whole: MergeField): boolean => { const p = num(part); const w = num(whole); return p !== null && w !== null && p > w + 0.5; };
  if (exceeds("sugars", "carbs")) warnings.push({ code: "sugars-exceed-carbs", field: "sugars" });
  if (exceeds("saturated", "fat")) warnings.push({ code: "saturated-exceeds-fat", field: "saturated" });

  const fromServing = NUTRIENT_KEYS.filter((k) => values[k]?.fromServing === true && valueProposals.some((p) => p.field === k));
  return ok(Object.freeze({
    proposals: Object.freeze([...identity, ...valueProposals]),
    kept: Object.freeze(kept),
    basis: valueProposals.some((p) => p.field !== "aisle") ? basis : null,
    barcode,
    derived: Object.freeze(derived),
    fromServing: Object.freeze(fromServing),
    merged,
    warnings: Object.freeze(warnings),
  }));
}

// ---------------------------------------------------------------- accepting

export type PhotoIdentityChange = Readonly<{ id: string; field: PhotoIdentityField; before: null; after: string }>;
export type PhotoIdentityConflict = Readonly<{ id: string; field: PhotoIdentityField; expected: null; actual: string }>;

export type PhotoAcceptOutcome = Readonly<{
  draft: FoodInput;
  changes: readonly (FieldChange | PhotoIdentityChange)[];
  conflicts: readonly (ProposalConflict | PhotoIdentityConflict)[];
  declined: readonly string[];
}>;

const isIdentity = (p: PhotoFoodProposal): p is PhotoIdentityProposal => p.field === "name" || p.field === "brand" || p.field === "barcode";
const CORE: readonly string[] = ["kcal", "protein", "carbs", "fat"];

/**
 * Applies the accepted photo proposals to the food as it is NOW (`acceptProposals` for the values, with its conflict
 * rule; the same rule for name, brand and barcode: written only if the field is still empty). With a kcal or macro
 * accepted the food stays unconfirmed (as with any AI value) and its source says how weak its core values are: any
 * estimate makes it `ai-estimate`, otherwise a value read on the label makes it `label`.
 */
export function acceptPhotoProposals(outcome: PhotoFoodOutcome, acceptedIds: readonly string[], draft: FoodInput): Result<PhotoAcceptOutcome, ProposalError> {
  const valueProposals = outcome.proposals.filter((p): p is PhotoValueProposal => !isIdentity(p));
  const identity = outcome.proposals.filter(isIdentity);
  const known = new Set(outcome.proposals.map((p) => p.id));
  for (const id of acceptedIds) if (!known.has(id)) return fail("unknown-proposal", null, `no proposal with id ${oneLineText(id, 80)}`);
  for (const p of identity) if (p.subject.id !== draft.id) return fail("wrong-subject", p.field, "the proposal is for another record");
  const accepted = new Set(acceptedIds);
  const acceptedValues = valueProposals.filter((p) => accepted.has(p.id));
  let base: FoodInput = draft;
  if (outcome.basis !== null && acceptedValues.some((p) => p.field !== "aisle")) {
    // the label is per 100 of the other unit: its values go in only while the food still has nothing tied to its basis
    if (hasBasisValues(draft) || draft.basis !== outcome.basis.from) return fail("conflict", "basis", "the food changed after the photos were read: read them again");
    base = { ...draft, basis: outcome.basis.to };
  }
  const values = acceptProposals(valueProposals, acceptedValues.map((p) => p.id), base);
  if (!values.ok) return values;

  let next: FoodInput = values.value.draft;
  const changes: (FieldChange | PhotoIdentityChange)[] = [...values.value.changes];
  const conflicts: (ProposalConflict | PhotoIdentityConflict)[] = [...values.value.conflicts];
  const declined = [...values.value.declined];
  for (const p of identity) {
    if (!accepted.has(p.id)) { declined.push(p.id); continue; }
    const actual = textOf(next[p.field]);
    if (actual !== "") { conflicts.push(Object.freeze({ id: p.id, field: p.field, expected: null, actual })); continue; }
    next = { ...next, [p.field]: p.proposed };
    changes.push(Object.freeze({ id: p.id, field: p.field, before: null, after: p.proposed }));
  }
  const touched = changes.filter((c) => CORE.includes(c.field)).map((c) => valueProposals.find((p) => p.id === c.id)?.source);
  if (touched.length > 0) {
    const untouchedCore = CORE.some((k) => !changes.some((c) => c.field === k) && next.per100[k as NutrientKey] !== null && next.per100[k as NutrientKey] !== undefined);
    const estimated = touched.includes("ai-estimate") || (untouchedCore && next.source === "ai-estimate");
    const source: FoodSource = estimated ? "ai-estimate" : "label";
    next = { ...next, source, confirmed: false };
  }
  return ok(Object.freeze({ draft: Object.freeze(next), changes: Object.freeze(changes), conflicts: Object.freeze(conflicts), declined: Object.freeze(declined) }));
}

// ---------------------------------------------------------------- summary

export type PhotoFieldStatus = "read" | "estimated" | "scanned" | "conflict" | "not-seen";

export type PhotoFoodSummary = Readonly<{
  /** Every field a photo can tell about, with what happened to it. */
  fields: Readonly<Record<PhotoField, PhotoFieldStatus>>;
  read: readonly PhotoField[];
  estimated: readonly PhotoField[];
  conflicts: readonly PhotoField[];
  notSeen: readonly PhotoField[];
  fromServing: readonly NutrientKey[];
  derived: readonly "kcal-from-kj"[];
  warnings: readonly PhotoWarningCode[];
  visibility: MergedPhotoReading["visibility"];
  confidence: AiConfidence | null;
}>;

const SUMMARY_FIELDS: readonly PhotoField[] = ["name", "brand", "barcode", "basis", "packSize", "pieceSize", "aisle", ...NUTRIENT_KEYS];

/** What the photos gave, as data for the review screen: read, estimated, in conflict or not seen, per field. */
export function foodFromPhotoSummary(outcome: PhotoFoodOutcome): PhotoFoodSummary {
  const { fields, conflicts } = outcome.merged;
  const statusOf = (field: PhotoField): PhotoFieldStatus => {
    if (field === "barcode" && outcome.barcode?.from === "scanner") return "scanned";
    if (field === "barcode" && outcome.barcode === null) return conflicts.some((c) => c.field === "barcode") ? "conflict" : "not-seen";
    if (conflicts.some((c) => c.field === field)) return "conflict";
    const c = field === "kcal" && outcome.derived.length > 0 ? fields.kj : fields[field];
    return c === undefined ? "not-seen" : c.state;
  };
  const all = Object.fromEntries(SUMMARY_FIELDS.map((f) => [f, statusOf(f)])) as Record<PhotoField, PhotoFieldStatus>;
  const where = (s: PhotoFieldStatus): readonly PhotoField[] => Object.freeze(SUMMARY_FIELDS.filter((f) => all[f] === s));
  return Object.freeze({
    fields: Object.freeze(all),
    read: where("read"),
    estimated: where("estimated"),
    conflicts: where("conflict"),
    notSeen: where("not-seen"),
    fromServing: outcome.fromServing,
    derived: outcome.derived,
    warnings: Object.freeze([...new Set(outcome.warnings.map((w) => w.code))]),
    visibility: outcome.merged.visibility,
    confidence: outcome.merged.confidence,
  });
}
