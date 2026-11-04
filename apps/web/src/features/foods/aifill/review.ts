import { findJsonObjects, parseAiFoodFill, parseAiPrice, type AiAnswerError } from "@sinew/data";
import {
  acceptPriceProposal,
  acceptProposals,
  createAiOrigin,
  createMoney,
  createPrice,
  createQuantity,
  err,
  isIsoDate,
  ok,
  proposeFoodFill,
  proposePrice,
  type AcceptOutcome,
  type AiConfidence,
  type AiFoodFillAnswer,
  type AiPriceEstimate,
  type FoodFillField,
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
import { CURRENCY, defaultPricePer, parseMinorUnits, type FoodForm } from "./form-bridge";
import type { Asked, FillReviewState } from "./nav";

/*
  From what the AI answered to what the person reviews, and from what the person accepted back to the form. Pure: the
  answer is read as data by the tolerant readers of @sinew/data, turned into proposals by the domain, and nothing is
  written. The form is TEXT; the proposals work on a food, so `draftFromForm` is the bridge one way and `applyAccepted`
  the other.
*/

/** What was read of an answer: the food part, the price part, and what could not be used. */
export interface FillAnswer {
  readonly food: AiFoodFillAnswer | null;
  readonly price: AiPriceEstimate | null;
  /** Parts of the answer that could not be used: only «price» can be dropped without refusing the answer. */
  readonly dropped: readonly "price"[];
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
  const dropped: "price"[] = [];
  let priceError: AiAnswerError | null = null;
  if (asked.price) {
    const read = readPrice(text);
    if (read === null) dropped.push("price");
    else if (read.ok) price = read.value;
    else {
      priceError = read.error;
      dropped.push("price");
    }
  }
  // A food part that was asked for and refused refuses the answer (the domain does not trust a model that gives impossible values for the rest).
  if (foodError !== null && !(foodError.kind === "invalid-shape" && price !== null)) return err(foodError);
  if (food === null && price === null) return err(priceError ?? { kind: "invalid-shape", message: "The AI answer has none of the values asked for" });
  return ok({ food, price, dropped });
}

// ---------------------------------------------------------------- the proposals

/** One proposal as the review lists it. The id is the one of the domain proposal (`food:<id>:<field>`, `food-price:<id>:price`). */
export interface FillRow {
  readonly id: string;
  readonly field: FoodFillField | "price";
  readonly kind: ProposalKind;
  readonly confidence: AiConfidence | null;
  readonly reason: string | null;
}

/** Why a part of the answer was left out, for the line the review shows. */
export type FillNote = "price-currency" | "price-unit" | "price-same";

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
  /** The price the form has now, as a price (to refuse a proposal made against another one). */
  readonly currentPrice: Price | null;
  /** The proposed values by id, to show them. */
  readonly values: ReadonlyMap<string, { readonly current: unknown; readonly proposed: unknown }>;
  readonly model: string;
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

const rowOf = (p: { id: string; field: FoodFillField | "price"; kind: ProposalKind; confidence: AiConfidence | null; reason: string | null }): FillRow => ({ id: p.id, field: p.field, kind: p.kind, confidence: p.confidence, reason: p.reason });

export function buildFillReview(state: FillReviewState): Result<FillReview, ReviewFailure> {
  const read = readFillAnswer(state.answer.text, state.asked);
  if (!read.ok || !isIsoDate(state.at)) return err("unreadable");
  const origin = createAiOrigin(state.answer.model, state.at);
  if (!origin.ok) return err("unreadable");
  const { form, id } = state.entry;
  const draft = draftFromForm(form, id);
  const notes: FillNote[] = [];
  const values = new Map<string, { current: unknown; proposed: unknown }>();

  let foodProposals: readonly FoodFillProposal[] = [];
  let kept: readonly FoodFillField[] = [];
  if (read.value.food !== null) {
    const outcome = proposeFoodFill(draft, read.value.food, origin.value);
    if (!outcome.ok) return err("impossible");
    foodProposals = outcome.value.proposals;
    kept = outcome.value.kept;
    for (const p of foodProposals) values.set(p.id, { current: p.current, proposed: p.proposed });
  }

  const currentPrice = priceOfForm(form, state.at);
  let priceProposal: PriceProposal | null = null;
  if (read.value.price !== null) {
    const estimate = read.value.price;
    if (estimate.currency !== CURRENCY) notes.push("price-currency");
    else if (!PRICE_UNITS[draft.basis].includes(estimate.perUnit as Unit)) notes.push("price-unit");
    else {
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
  if (read.value.dropped.includes("price") && read.value.price === null) notes.push("price-unit");

  const all: FillRow[] = [...foodProposals.map((p) => ({ preselected: p.preselected, row: rowOf(p) })), ...(priceProposal === null ? [] : [{ preselected: priceProposal.preselected, row: rowOf(priceProposal) }])].map((x) => ({ ...x.row, preselected: x.preselected })) as FillRow[];
  const flags = new Map<string, boolean>([...foodProposals.map((p): [string, boolean] => [p.id, p.preselected]), ...(priceProposal === null ? [] : [[priceProposal.id, priceProposal.preselected] as [string, boolean]])]);
  return ok({
    draft,
    rows: all.filter((r) => flags.get(r.id) === true),
    doubts: all.filter((r) => flags.get(r.id) !== true),
    kept,
    notes,
    foodProposals,
    priceProposal,
    currentPrice,
    values,
    model: state.answer.model,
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
  const foodIds = accepted.filter((id) => review.foodProposals.some((p) => p.id === id));
  const outcome = acceptProposals(review.foodProposals, foodIds, review.draft);
  if (!outcome.ok) return outcome;
  let next = writeFoodChanges(form, outcome.value);
  let changed = outcome.value.changes.length;
  let conflicts = outcome.value.conflicts.length;
  if (outcome.value.changes.some((c) => NUTRIENT_FIELDS.includes(c.field))) next = { ...next, source: "ai-estimate", confirmed: false };

  const proposal = review.priceProposal;
  if (proposal !== null && accepted.includes(proposal.id)) {
    const price = acceptPriceProposal(proposal, review.draft.id, review.currentPrice);
    if (price.ok) {
      next = { ...next, priceAmount: minorText(price.value.money.minor), pricePer: { amount: price.value.per.amount, unit: price.value.per.unit }, priceAiAt: price.value.asOf };
      changed += 1;
    } else conflicts += 1;
  }
  return ok({ form: next, changed, conflicts });
}

function minorText(minor: number): string {
  const major = Math.floor(minor / 100);
  const cents = minor % 100;
  return cents === 0 ? String(major) : `${major}.${String(cents).padStart(2, "0")}`;
}

export { defaultPricePer };
