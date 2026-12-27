import { findJsonObjects, parseAiFoodFill, parseAiPrice, type AiAnswerError } from "@sinew/data";
import {
  acceptPriceProposal,
  acceptProposals,
  createAiOrigin,
  createReferenceOrigin,
  createMoney,
  createPrice,
  createQuantity,
  err,
  isIsoDate,
  NUTRIENT_KEYS,
  ok,
  proposeFoodFill,
  proposePrice,
  type AcceptOutcome,
  type AiConfidence,
  type AiFoodFillAnswer,
  type AiPriceEstimate,
  type FoodFillField,
  type NutrientKey,
  type FoodFillProposal,
  type FoodInput,
  type Price,
  type PriceProposal,
  type ProposalError,
  type ProposalKind,
  type Result,
  type Unit,
} from "@sinew/domain";
import { draftFromForm } from "../capture/draft";
import { CURRENCY, type FoodForm, type FormReference } from "../lib/food-form";
import { minorToText, parseMinorUnits } from "../lib/numbers";
import { coherenceIssues, mergeEstimates, type Discord, type IssueCode } from "./checks";
import type { Asked, FillReviewState, ReferenceMatch } from "./nav";

/*
  From what the AI answered to what the person reviews, and from what the person accepted back to the form. Pure: the
  answer is read as data by the tolerant readers of @sinew/data, turned into proposals by the domain, and nothing is
  written. The form is TEXT; the proposals work on a food, so `draftFromForm` is the bridge one way and `applyAccepted`
  the other.
*/

/** What was read of an answer: the food part and the price part (each `null` when not asked or not usable). */
export interface FillAnswer {
  readonly food: AiFoodFillAnswer | null;
  readonly price: AiPriceEstimate | null;
}

const hasCorrectionsKey = (text: string): boolean => {
  const objects = findJsonObjects(text);
  return objects.ok && objects.value.some((o) => Object.keys(o).some((k) => /^(corrections|correzioni)$/i.test(k)));
};

/** The price object of the answer (`{"price": {"price": 2.3, …}}`), or the flat form (`{"price": 2.3, "currency": …}`); `null` when there is none. */
function readPrice(text: string): Result<AiPriceEstimate, AiAnswerError> | null {
  const objects = findJsonObjects(text);
  if (objects.ok) {
    for (const object of objects.value) {
      const nested = object["price"];
      if (typeof nested === "object" && nested !== null && !Array.isArray(nested)) {
        const read = parseAiPrice(JSON.stringify(nested), { currency: CURRENCY });
        return read.ok ? ok(read.value.answer) : read;
      }
    }
  }
  const flat = parseAiPrice(text, { currency: CURRENCY });
  if (flat.ok) return ok(flat.value.answer);
  return flat.error.kind === "invalid-shape" ? null : flat;
}

/**
 * Reads the text the AI gave. The food part follows `parseAiFoodFill` (an impossible value anywhere refuses the whole
 * answer; the next service is then asked). A price that cannot be used is dropped without refusing the rest. An answer
 * with nothing in it, or that is not a JSON object, is an error: nothing is applied from it.
 */
export function readFillAnswer(text: string, asked: Asked): Result<FillAnswer, AiAnswerError> {
  let food: AiFoodFillAnswer | null = null;
  let foodError: AiAnswerError | null = null;
  if (asked.fill || asked.correct) {
    const read = parseAiFoodFill(text);
    if (read.ok) {
      food = { ...read.value.answer, fill: asked.fill ? read.value.answer.fill : {}, corrections: asked.correct ? read.value.answer.corrections : {} };
    } else if (read.error.kind === "invalid-shape" && hasCorrectionsKey(text)) {
      // «Nothing is wrong, nothing to add»: a real answer, with no proposal in it.
      food = { fill: {}, corrections: {} };
    } else foodError = read.error;
  }
  let price: AiPriceEstimate | null = null;
  let priceError: AiAnswerError | null = null;
  if (asked.price) {
    const read = readPrice(text);
    if (read !== null && read.ok) price = read.value;
    else if (read !== null) priceError = read.error;
  }
  // A food part that was asked for and refused refuses the answer (the domain does not trust a model that gives impossible values for the rest).
  if (foodError !== null && !(foodError.kind === "invalid-shape" && price !== null)) return err(foodError);
  if (food === null && price === null) return err(priceError ?? { kind: "invalid-shape", message: "The AI answer has none of the values asked for" });
  return ok({ food, price });
}

// ---------------------------------------------------------------- the proposals

/** Why a proposal is not selected to start with: the numbers do not add up, or the two models disagree (both values are kept). */
export type RowWarning = { readonly kind: "incoherent"; readonly code: IssueCode } | { readonly kind: "discordant"; readonly a: number; readonly b: number };

/** Where the values of a row come from: the reference database, or an AI estimate. Never mixed within a row. */
export type RowFrom = "reference" | "ai";

/** One proposal as the review lists it. The id is the one of the domain proposal (`food:<id>:<field>`, `food-price:<id>:price`). */
export interface FillRow {
  readonly id: string;
  readonly field: FoodFillField | "price";
  readonly kind: ProposalKind;
  readonly from: RowFrom;
  readonly confidence: AiConfidence | null;
  readonly reason: string | null;
  readonly warning: RowWarning | null;
  /** Whether the review starts with it selected: a warning is read before it is taken. */
  readonly checked: boolean;
}

/** Why a part of the answer was left out, for the line the review shows. */
export type FillNote = "price-currency" | "price-unit" | "price-same" | "price-unreadable";

export interface FillReview {
  /** The food as the form is now: what the accepted proposals are applied to. */
  readonly draft: FoodInput;
  /** Rows the person can accept or reject, in the order of the fields, the price last. */
  readonly rows: readonly FillRow[];
  /** Corrections of a value the person confirmed by hand: raised as a doubt, never offered. */
  readonly doubts: readonly FillRow[];
  /** Fields the AI had a value for but that were already filled and not flagged as wrong. */
  readonly kept: readonly FoodFillField[];
  readonly notes: readonly FillNote[];
  readonly foodProposals: readonly FoodFillProposal[];
  readonly priceProposal: PriceProposal | null;
  /** The day of the answer: the date a price typed meanwhile would carry. */
  readonly today: string;
  /** The proposed values by id, to show them. */
  readonly values: ReadonlyMap<string, { readonly current: unknown; readonly proposed: unknown }>;
  readonly model: string;
  /** Where the values come from, for the line that says so. */
  readonly source: { readonly via: "reference"; readonly match: ReferenceMatch } | { readonly via: "gemini"; readonly models: readonly string[] };
}

export type ReviewFailure = "unreadable" | "impossible";

const PRICE_UNITS: Readonly<Record<"g" | "ml", readonly Unit[]>> = { g: ["kg", "g", "piece", "pack"], ml: ["l", "ml", "piece", "pack"] };

/** The price the form shows, as a price: typed by the person (confirmed) unless an AI estimated it and nobody changed it since. */
export function priceOfForm(form: FoodForm, today: string): Price | null {
  const typed = parseMinorUnits(form.priceAmount);
  if (typed.kind !== "minor") return null;
  const money = createMoney(typed.minor, CURRENCY);
  const per = createQuantity(form.pricePer.amount, form.pricePer.unit);
  if (!money.ok || !per.ok) return null;
  const estimatedOn = form.priceAiAt !== null && isIsoDate(form.priceAiAt) ? form.priceAiAt : null;
  if (!isIsoDate(today)) return null;
  const made = estimatedOn === null ? createPrice(money.value, per.value, "user", today, true) : createPrice(money.value, per.value, "ai-estimate", estimatedOn, false);
  return made.ok ? made.value : null;
}

const NUTRIENT_SET: ReadonlySet<string> = new Set(NUTRIENT_KEYS);
const isNutrientProposal = (p: FoodFillProposal | PriceProposal): p is FoodFillProposal & { readonly field: NutrientKey } => NUTRIENT_SET.has(p.field);

export function buildFillReview(state: FillReviewState): Result<FillReview, ReviewFailure> {
  if (!isIsoDate(state.at)) return err("unreadable");
  const { form, id } = state;
  const draft = draftFromForm(form, id);
  const notes: FillNote[] = [];
  const values = new Map<string, { current: unknown; proposed: unknown }>();

  let food: AiFoodFillAnswer | null;
  let estimate: AiPriceEstimate | null = null;
  let asked: Asked = state.asked;
  let discordant: ReadonlyMap<FoodFillField, Discord> = new Map();
  let originModel: string;
  let source: FillReview["source"];
  if (state.via === "reference") {
    // The numbers are the record's. Only the empty nutrient fields are filled; nothing is corrected and no price is asked.
    food = { fill: state.match.candidate.per100, corrections: {}, confidence: null, reason: null };
    asked = { fill: true, correct: false, price: false };
    originModel = `usda-fdc:${state.match.candidate.id}`;
    source = { via: "reference", match: state.match };
  } else {
    const reads = state.answers.flatMap((answer) => {
      const read = readFillAnswer(answer.text, state.asked);
      return read.ok ? [{ answer, read: read.value }] : [];
    });
    const last = reads.at(-1);
    if (last === undefined) return err("unreadable");
    const merged = mergeEstimates(reads.flatMap((r) => (r.read.food === null ? [] : [r.read.food])));
    food = merged === null ? null : merged.answer;
    discordant = merged === null ? new Map() : merged.discordant;
    estimate = [...reads].reverse().find((r) => r.read.price !== null)?.read.price ?? null;
    originModel = last.answer.model;
    source = { via: "gemini", models: reads.map((r) => r.answer.model) };
  }
  // The values of a record are read, not estimated: its origin says so and names the record.
  const origin = state.via === "reference" ? createReferenceOrigin("usda-fdc", state.match.candidate.id, state.at) : createAiOrigin(originModel, state.at);
  if (!origin.ok) return err("unreadable");

  let foodProposals: readonly FoodFillProposal[] = [];
  let kept: readonly FoodFillField[] = [];
  if (food !== null) {
    const outcome = proposeFoodFill(draft, food, origin.value);
    if (!outcome.ok) return err("impossible");
    foodProposals = outcome.value.proposals;
    kept = outcome.value.kept;
    for (const p of foodProposals) values.set(p.id, { current: p.current, proposed: p.proposed });
  }

  const currentPrice = priceOfForm(form, state.at);
  let priceProposal: PriceProposal | null = null;
  if (estimate !== null) {
    if (estimate.currency !== CURRENCY) notes.push("price-currency");
    else if (!PRICE_UNITS[draft.basis].includes(estimate.perUnit as Unit)) notes.push("price-unit");
    else {
      if (origin.value.source !== "ai-estimate") return err("impossible");
      const made = proposePrice(estimate, { foodId: draft.id, current: currentPrice, origin: origin.value });
      if (!made.ok) return err("impossible");
      const same = currentPrice !== null && currentPrice.money.minor === made.value.proposed.money.minor && currentPrice.per.amount === made.value.proposed.per.amount && currentPrice.per.unit === made.value.proposed.per.unit;
      if (same) notes.push("price-same");
      else {
        priceProposal = made.value;
        values.set(made.value.id, { current: made.value.current, proposed: made.value.proposed });
      }
    }
  }
  if (asked.price && estimate === null) notes.push("price-unreadable");

  // The numbers of an AI estimate are checked together with the ones already in the form. A record of the database is not second-guessed.
  const together: Partial<Record<NutrientKey, number>> = {};
  for (const key of NUTRIENT_KEYS) {
    const typed = draft.per100[key];
    if (typeof typed === "number") together[key] = typed;
  }
  for (const p of foodProposals) if (isNutrientProposal(p)) together[p.field] = p.proposed;
  const issues = source.via === "gemini" ? coherenceIssues(together) : [];
  const warningOf = (field: string): RowWarning | null => {
    const split = discordant.get(field as FoodFillField);
    if (split !== undefined) return { kind: "discordant", a: split.a, b: split.b };
    const issue = issues.find((i) => (i.fields as readonly string[]).includes(field));
    return issue === undefined ? null : { kind: "incoherent", code: issue.code };
  };

  const from: RowFrom = source.via === "reference" ? "reference" : "ai";
  const rowOf = (p: FoodFillProposal | PriceProposal): FillRow => {
    const warning = p.kind === "fill" && p.field !== "price" ? warningOf(p.field) : null;
    return { id: p.id, field: p.field, kind: p.kind, from, confidence: from === "reference" ? null : p.confidence, reason: from === "reference" ? null : p.reason, warning, checked: warning === null };
  };
  const chosen = [...foodProposals, ...(priceProposal === null ? [] : [priceProposal])];
  const rows = chosen.filter((p) => p.preselected).map(rowOf);
  const doubts = chosen.filter((p) => !p.preselected).map(rowOf);
  return ok({
    draft,
    rows,
    doubts,
    kept,
    notes,
    foodProposals,
    priceProposal,
    today: state.at,
    values,
    model: originModel,
    source,
  });
}

// ---------------------------------------------------------------- accepting

export interface Applied {
  readonly form: FoodForm;
  /** How many fields were written. */
  readonly changed: number;
  /** Accepted, but the field changed after the proposal was made: not written. */
  readonly conflicts: number;
}

const NUTRIENT_FIELDS: readonly string[] = ["kcal", "protein", "carbs", "fat", "fibre", "sugars", "saturated", "salt"];
const isQuantityLike = (value: unknown): value is { readonly amount: number; readonly unit: Unit } => typeof value === "object" && value !== null && "amount" in value && "unit" in value;

/** The changes of the domain written into the form's text; whatever else the person typed is not touched. */
function writeFoodChanges(form: FoodForm, outcome: AcceptOutcome): FoodForm {
  let next: FoodForm = form;
  const per100 = { ...form.per100 };
  for (const change of outcome.changes) {
    const value: unknown = change.after;
    if (change.field === "pieceSize" && isQuantityLike(value)) next = { ...next, piece: { amount: value.amount, unit: value.unit } };
    else if (change.field === "packSize" && isQuantityLike(value)) next = { ...next, pack: { amount: value.amount, unit: value.unit } };
    else if (change.field === "aisle" && typeof value === "string") next = { ...next, aisle: outcome.draft.aisle ?? next.aisle, aisleBy: "ai" };
    else if (typeof value === "number" && NUTRIENT_FIELDS.includes(change.field)) per100[change.field as keyof typeof per100] = String(value);
  }
  return { ...next, per100 };
}

/**
 * Applies EXACTLY the accepted proposals (by id) to the form as it is now. The ones not accepted leave their fields as
 * they were. A value an AI wrote is never «verified»: when a nutrient is written the values become an AI estimate, not
 * confirmed (the person confirms them with the switch when they have checked). An AI price stays an unconfirmed estimate.
 */
export function applyAccepted(review: FillReview, accepted: readonly string[], form: FoodForm): Result<Applied, ProposalError> {
  // Only what was offered can be taken: a doubt about a value the person confirmed is never applied, whatever is asked.
  const offered = new Set(review.rows.map((row) => row.id));
  const chosen = accepted.filter((id) => offered.has(id));
  const foodIds = chosen.filter((id) => review.foodProposals.some((p) => p.id === id));
  // Against the form as it is NOW: a field the person changed since the proposal was made is a conflict, not overwritten.
  const outcome = acceptProposals(review.foodProposals, foodIds, draftFromForm(form, review.draft.id));
  if (!outcome.ok) return outcome;
  let next = writeFoodChanges(form, outcome.value);
  let changed = outcome.value.changes.length;
  let conflicts = outcome.value.conflicts.length;
  const wroteNutrient = outcome.value.changes.some((c) => NUTRIENT_FIELDS.includes(c.field));
  if (wroteNutrient && review.source.via === "reference") {
    // The record is kept with the food. The food is «from the reference» only if every value it has now was written here; otherwise its source is left as it was.
    const written = new Set<string>(outcome.value.changes.map((c) => c.field));
    const others = NUTRIENT_FIELDS.some((f) => form.per100[f as NutrientKey].trim() !== "" && !written.has(f));
    const candidate = review.source.match.candidate;
    const record: FormReference = { provider: "usda-fdc", id: candidate.id, name: candidate.name, dataType: candidate.dataType, accessedAt: review.today };
    next = { ...next, reference: record, ...(others ? {} : { source: "reference" as const, confirmed: false }) };
  } else if (wroteNutrient) next = { ...next, source: "ai-estimate", confirmed: false };

  const proposal = review.priceProposal;
  if (proposal !== null && chosen.includes(proposal.id)) {
    const price = acceptPriceProposal(proposal, review.draft.id, priceOfForm(form, review.today));
    if (price.ok) {
      next = { ...next, priceAmount: minorToText(price.value.money.minor), pricePer: { amount: price.value.per.amount, unit: price.value.per.unit }, priceAiAt: price.value.asOf };
      changed += 1;
    } else conflicts += 1;
  }
  return ok({ form: next, changed, conflicts });
}
