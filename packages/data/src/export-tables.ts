import {
  fromDayNumber,
  minorUnitsPerMajor,
  MICRO_KEYS,
  MICRO_UNITS,
  NUTRIENT_KEYS,
  type Money,
  type FreeIntake,
  type PlanRef,
  type Result,
} from "@sinew/domain";
import { dailyStepsFromData } from "./activity-records";
import { removedSessionFromData, sessionFromData } from "./session-records";
import {
  foodFromData,
  movementFromData,
  plannedFromData,
  planItemFromData,
  recipeFromData,
} from "./domain-records";
import { progressPhotoFromData } from "./progress-photo-records";
import { bodyMeasurementFromData } from "./measure-records";
import { extraPurchaseFromData, foodPriceFromData, shoppingExtraFromData } from "./price-records";
import { foodMicrosFromData } from "./food-micros-records";
import { spendBudgetFromData } from "./spending-settings-records";
import { fillPreferencesFromData } from "./fill-preferences-records";
import { foodMarkFromData } from "./food-marks-records";
import { scriptReferencesFromData, SCRIPT_REFERENCE_KEYS } from "./script-references-records";
import { bodyCompositionSettingsFromData, bodyCompositionReferenceFromData, scaleMeasurementFromData } from "./scale-records";
import { nutritionTargetsFromData } from "./nutrition-targets-records";
import { profileFromData } from "./profile-records";
import { personalRecordFromData } from "./record-records";
import { mealTimesFromData, supplementFromData, supplementIntakeFromData } from "./supplement-records";
import type { StoredRecord } from "./record";
import { sessionEffortFromData } from "./effort-records";
import { gearFromData, gearUseFromData } from "./gear-records";
import { healthMeasureFromData } from "./health-records";
import { runTestFromData } from "./run-test-records";
import { journalEntryFromData, sorenessDayFromData } from "./lifestyle-records";
import { customExerciseFromData } from "./custom-exercise-records";
import { SESSION_FIELDS, SORENESS_GROUPS, type SessionEdits } from "@sinew/domain";
import { recurringMealFromData } from "./recurring-records";
import { weekTemplateFromData } from "./template-records";
import { dailyWellnessFromData } from "./wellness-records";
import { goalFromData, mealLogFromData, plannedWorkoutFromData, weighInFromData } from "./training-records";
import { workoutSessionFromData } from "./workout-session-records";

/**
 * Export to tables, to open the data in a spreadsheet. Pure: no clock, no network, no libraries.
 *
 * `exportTables` turns the stored records into one table per kind of data (a recipe and its ingredients are two tables,
 * because a recipe has many ingredients). The tables are neutral about language and locale: the headers come from the
 * caller, numbers are canonical decimal text with a dot, dates are ISO. `toCsv` writes one table as RFC 4180 text and is
 * where the decimal separator, the delimiter and the protection against formula injection are applied.
 *
 * Rules that hold for every table:
 *  - a deleted record (tombstone) is not exported, and a live record that the domain refuses to read is not exported
 *    either: it goes to `skipped` with a one-line reason and never stops the rest;
 *  - unknown is an empty cell, never 0; money is written from whole cents with integer arithmetic;
 *  - what the user sees is names, not internal ids; ids appear only with `includeIds`;
 *  - the secrets of the device live outside the records and are not part of any table; collections without a table
 *    here (caches, import marks) are not exported at all;
 *  - rows are sorted by their content with the final tie broken by id, so the same data gives the same tables whatever
 *    the order of the input.
 */

// ---------------------------------------------------------------- cells

/**
 * A cell is empty (`null`), text, or a number. A number carries canonical decimal text (`-12.5`, a dot, no exponent):
 * the CSV writer decides how it looks. The two kinds exist because the injection rule treats them differently.
 */
export type Cell = null | Readonly<{ kind: "text"; value: string }> | Readonly<{ kind: "number"; value: string }>;

export interface TableColumn {
  /** Stable identifier of the column, the same in every release; headers are looked up by it. */
  readonly key: string;
  /** The header written by the caller (translated), or the key when the caller has none. */
  readonly header: string;
  /** Unit of the values (`g`, `kcal`, `s`, `kg`, `cm`, `%`), or null when the column has none or the unit is in another column. */
  readonly unit: string | null;
}

export interface ExportTable {
  /** Stable identifier: `foods`, `recipes`, `recipe_ingredients`, `plan_items`, ... */
  readonly name: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly (readonly Cell[])[];
}

export interface SkippedRecord {
  readonly collection: string;
  readonly id: string;
  /** One line, no line breaks. */
  readonly reason: string;
}

export interface ExportResult {
  readonly tables: readonly ExportTable[];
  readonly skipped: readonly SkippedRecord[];
}

export interface ExportOptions {
  /** The text of a column header, in the language of the person. Called with the table name and the column key. */
  readonly header: (table: string, column: string) => string;
  /** Add the internal ids (record ids, references to other records). Off by default: they mean nothing to a person. */
  readonly includeIds?: boolean;
}

const text = (value: string | null | undefined): Cell => (value === null || value === undefined ? null : { kind: "text", value });

const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;

/**
 * The plain decimal text of a finite number below 1e21 in size (JavaScript writes an exponent only for very small
 * numbers, below 1e-6, and from 1e21 up): never an exponent, never `-0`. Larger numbers have no plain text here.
 */
function decimalText(n: number): string | null {
  const shown = String(n);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(shown);
  if (match === null) return shown;
  const [, sign = "", whole = "", fraction = "", exponent = "0"] = match;
  const point = whole.length + Number(exponent);
  return point > 0 ? null : `${sign}0.${"0".repeat(-point)}${whole}${fraction}`;
}

/** A number cell; a missing, non-finite or unrepresentable (1e21 and up) value is an empty cell, never 0. */
const num = (value: number | null | undefined): Cell => {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const shown = decimalText(value);
  return shown === null ? null : { kind: "number", value: shown };
};

const bool = (value: boolean | undefined): Cell => (value === undefined ? null : text(value ? "true" : "false"));

/** Whole cents to the amount in major units, with all the decimals of the currency: no floating point involved. */
function moneyText(money: Money): string {
  const per = minorUnitsPerMajor(money.currency);
  const rest = money.minor % per;
  const decimals = String(per).length - 1;
  return `${(money.minor - rest) / per}.${String(rest).padStart(decimals, "0")}`;
}

const moneyCells = (money: Money | undefined): readonly [Cell, Cell] => (money === undefined ? [null, null] : [{ kind: "number", value: moneyText(money) }, text(money.currency)]);

const pad = (n: number, width: number): string => String(n).padStart(width, "0");

/** `YYYY-MM-DDTHH:MM:SSZ` (UTC) from epoch milliseconds, by integer arithmetic. */
function isoInstant(ms: number): Cell {
  if (!Number.isFinite(ms)) return null;
  const seconds = (ms - (((ms % 1000) + 1000) % 1000)) / 1000;
  const rest = ((seconds % 86400) + 86400) % 86400;
  const days = (seconds - rest) / 86400;
  const hours = (rest - (rest % 3600)) / 3600;
  const minutes = ((rest % 3600) - (rest % 60)) / 60;
  return text(`${fromDayNumber(days)}T${pad(hours, 2)}:${pad(minutes, 2)}:${pad(rest % 60, 2)}Z`);
}

const importedValues = (edits: SessionEdits): string | null => SESSION_FIELDS.flatMap((f) => (edits[f] === undefined ? [] : [`${f}=${String(edits[f].imported ?? "(none)")}`])).join("; ") || null;

const clock = (minuteOfDay: number | undefined): Cell => {
  if (minuteOfDay === undefined || !Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay > 1439) return null;
  const minutes = minuteOfDay % 60;
  return text(`${pad((minuteOfDay - minutes) / 60, 2)}:${pad(minutes, 2)}`);
};

// ---------------------------------------------------------------- specs

interface ColumnSpec {
  readonly key: string;
  readonly unit?: string;
  /** An internal id: written only with `includeIds`. */
  readonly id?: true;
}

interface TableSpec {
  readonly name: string;
  readonly columns: readonly ColumnSpec[];
}

/** One row before sorting: the sort key (compared by code unit, field by field) and the cells by column key. */
interface DraftRow {
  readonly sort: readonly string[];
  readonly cells: Readonly<Record<string, Cell>>;
}

type Labels = ReadonlyMap<string, string>;

interface ReadOk {
  /** Name shown when other records point at this one. */
  readonly label: string | null;
  readonly rows: (labels: Labels) => Readonly<Record<string, readonly DraftRow[]>>;
}

interface CollectionSpec {
  readonly collection: string;
  readonly tables: readonly TableSpec[];
  readonly read: (data: unknown, id: string) => Result<ReadOk, string>;
}

const labelKey = (collection: string, id: string): string => `${collection}\u0000${id}`;
const nameOf = (labels: Labels, collection: string, id: string): Cell => text(labels.get(labelKey(collection, id)));

/** Sort field for text: case-insensitive first (locale independent), then exact, so the order never depends on the machine. */
const REFERENCE_UNITS: Readonly<Record<(typeof SCRIPT_REFERENCE_KEYS)[number], string>> = { paceSecondsPerKm: "s/km", ftpWatts: "W", hrBpm: "bpm", distancePaceSecondsPerKm: "s/km", secondsPerRep: "s", defaultRestSeconds: "s" };
const sortText = (value: string | null | undefined): readonly string[] => [(value ?? "").toLowerCase(), value ?? ""];
const sortNumber = (n: number): string => pad(n, 8);

function spec<T>(
  collection: string,
  tables: readonly TableSpec[],
  read: (data: unknown) => Result<T, string>,
  label: (value: T) => string | null,
  rows: (value: T, id: string, labels: Labels) => Readonly<Record<string, readonly DraftRow[]>>,
): CollectionSpec {
  return {
    collection,
    tables,
    read: (data, id) => {
      const made = read(data);
      return made.ok ? { ok: true, value: { label: label(made.value), rows: (labels) => rows(made.value, id, labels) } } : made;
    },
  };
}

/** Free energy (eaten, or a planned treat): a row of kind «free», the label as the item, and only the numbers the person gave (unknown stays empty). */
const noFreeCells: Readonly<Record<string, Cell>> = { freeKcal: null, freeProtein: null, freeCarbs: null, freeFat: null, freeSource: null };
const freeCells = (free: FreeIntake): Readonly<Record<string, Cell>> => ({
  kind: text("free"),
  foodId: null,
  recipeId: null,
  item: text(free.label),
  amount: null,
  unit: null,
  servings: null,
  freeKcal: num(free.kcal),
  freeProtein: free.protein === null ? null : num(free.protein),
  freeCarbs: free.carbs === null ? null : num(free.carbs),
  freeFat: free.fat === null ? null : num(free.fat),
  freeSource: text(free.source),
});

const refCells = (ref: PlanRef, labels: Labels): Readonly<Record<string, Cell>> => {
  if (ref.kind === "free") return freeCells(ref.free);
  return ref.kind === "food"
    ? { kind: text("food"), foodId: text(ref.foodId), item: nameOf(labels, "foods", ref.foodId), amount: num(ref.quantity.amount), unit: text(ref.quantity.unit), servings: null, ...noFreeCells }
    : { kind: text("recipe"), recipeId: text(ref.recipeId), item: nameOf(labels, "recipes", ref.recipeId), amount: null, unit: null, servings: num(ref.servings), ...noFreeCells };
};

const refColumns: readonly ColumnSpec[] = [
  { key: "kind" },
  { key: "foodId", id: true },
  { key: "recipeId", id: true },
  { key: "item" },
  { key: "amount" },
  { key: "unit" },
  { key: "servings" },
  { key: "freeKcal" },
  { key: "freeProtein" },
  { key: "freeCarbs" },
  { key: "freeFat" },
  { key: "freeSource" },
];

const dayRow = (day: string, rest: readonly string[], id: string): readonly string[] => [day, ...rest, id];

const SPECS: readonly CollectionSpec[] = [
  spec(
    "foods",
    [
      {
        name: "foods",
        columns: [
          { key: "id", id: true },
          { key: "name" },
          { key: "brand" },
          // Every nutrient is per 100 of the basis (`g` or `ml`).
          { key: "basis" },
          ...NUTRIENT_KEYS.map((key): ColumnSpec => ({ key, unit: key === "kcal" ? "kcal" : "g" })),
          { key: "barcode" },
          { key: "source" },
          { key: "confirmed" },
          { key: "pieceAmount" },
          { key: "pieceUnit" },
          { key: "packAmount" },
          { key: "packUnit" },
          { key: "aisle" },
          { key: "description" },
          // The letter only (a to e), empty when nobody stated one; the photo is a reference to a picture, not data to read in a table.
          { key: "nutriScore" },
          // The meal role (P, C, V, F, R, D, S) and the range of one portion for the filling towards the limits; empty when not stated.
          { key: "role" },
          { key: "portionMin" },
          { key: "portionMax" },
          { key: "portionUnit" },
        ],
      },
    ],
    foodFromData,
    (food) => food.name,
    (food, id) => ({
      foods: [
        {
          sort: [...sortText(food.name), id],
          cells: {
            id: text(id),
            name: text(food.name),
            brand: text(food.brand),
            basis: text(food.basis),
            ...Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, num(food.per100[key])])),
            barcode: text(food.barcode),
            source: text(food.source),
            confirmed: bool(food.confirmed),
            pieceAmount: num(food.pieceSize?.amount),
            pieceUnit: text(food.pieceSize?.unit),
            packAmount: num(food.packSize?.amount),
            packUnit: text(food.packSize?.unit),
            aisle: text(food.aisle),
            description: text(food.description),
            nutriScore: text(food.nutriScore?.grade),
            role: text(food.role),
            portionMin: num(food.portion?.min.amount),
            portionMax: num(food.portion?.max.amount),
            portionUnit: text(food.portion?.min.unit),
          },
        },
      ],
    }),
  ),
  spec(
    "recipes",
    [
      { name: "recipes", columns: [{ key: "id", id: true }, { key: "name" }, { key: "servings" }, { key: "timeMinutes", unit: "min" }, { key: "ingredientCount" }, { key: "method" }, { key: "role" }, { key: "portionMin" }, { key: "portionMax" }] },
      {
        name: "recipe_ingredients",
        columns: [{ key: "recipeId", id: true }, { key: "recipe" }, { key: "position" }, { key: "foodId", id: true }, { key: "food" }, { key: "amount" }, { key: "unit" }],
      },
    ],
    recipeFromData,
    (recipe) => recipe.name,
    (recipe, id, labels) => ({
      recipes: [
        {
          sort: [...sortText(recipe.name), id],
          cells: {
            id: text(id),
            name: text(recipe.name),
            servings: num(recipe.servings),
            timeMinutes: num(recipe.timeMinutes),
            ingredientCount: num(recipe.ingredients.length),
            method: text(recipe.method),
            // The meal role and the servings range of the filling towards the limits; empty when not stated.
            role: text(recipe.role),
            portionMin: num(recipe.portion?.min),
            portionMax: num(recipe.portion?.max),
          },
        },
      ],
      recipe_ingredients: recipe.ingredients.map((ingredient, index) => ({
        sort: [...sortText(recipe.name), id, sortNumber(index)],
        cells: {
          recipeId: text(id),
          recipe: text(recipe.name),
          position: num(index + 1),
          foodId: text(ingredient.foodId),
          food: nameOf(labels, "foods", ingredient.foodId),
          amount: num(ingredient.quantity.amount),
          unit: text(ingredient.quantity.unit),
        },
      })),
    }),
  ),
  spec(
    "plan_items",
    [{ name: "plan_items", columns: [{ key: "id", id: true }, { key: "day" }, { key: "slot" }, ...refColumns, { key: "locked" }, { key: "skipped" }] }],
    planItemFromData,
    () => null,
    (item, id, labels) => ({
      plan_items: [{ sort: dayRow(item.day, [item.slot], id), cells: { id: text(id), day: text(item.day), slot: text(item.slot), ...refCells(item.ref, labels), locked: bool(item.locked), skipped: bool(item.skipped) } }],
    }),
  ),
  spec(
    "planned_consumption",
    [
      {
        name: "planned_consumption",
        columns: [{ key: "id", id: true }, { key: "day" }, { key: "foodId", id: true }, { key: "food" }, { key: "amount" }, { key: "unit" }, { key: "fulfilledBy", id: true }, { key: "fulfilled" }],
      },
    ],
    plannedFromData,
    () => null,
    (planned, id, labels) => ({
      planned_consumption: [
        {
          sort: dayRow(planned.day, sortText(nameOf(labels, "foods", planned.foodId)?.value), id),
          cells: {
            id: text(id),
            day: text(planned.day),
            foodId: text(planned.foodId),
            food: nameOf(labels, "foods", planned.foodId),
            amount: num(planned.quantity.amount),
            unit: text(planned.quantity.unit),
            fulfilledBy: text(planned.fulfilledBy),
            fulfilled: bool(planned.fulfilledBy !== undefined),
          },
        },
      ],
    }),
  ),
  spec(
    "meal_log",
    [{ name: "meal_log", columns: [{ key: "id", id: true }, { key: "day" }, { key: "slot" }, ...refColumns, { key: "plannedItemId", id: true }] }],
    mealLogFromData,
    () => null,
    (entry, id, labels) => ({
      meal_log: [{ sort: dayRow(entry.day, [entry.slot], id), cells: { id: text(id), day: text(entry.day), slot: text(entry.slot), ...(entry.ref === undefined ? freeCells(entry.free) : refCells(entry.ref, labels)), plannedItemId: text(entry.plannedItemId) } }],
    }),
  ),
  spec(
    "stock_movements",
    [
      {
        name: "stock_movements",
        columns: [
          { key: "id", id: true },
          { key: "day" },
          { key: "kind" },
          { key: "foodId", id: true },
          { key: "food" },
          { key: "amount" },
          { key: "unit" },
          { key: "paid" },
          { key: "currency" },
          { key: "expiresOn" },
          { key: "reverses", id: true },
        ],
      },
    ],
    movementFromData,
    () => null,
    (movement, id, labels) => {
      const [paid, currency] = movement.kind === "reversal" ? [null, null] : moneyCells(movement.paid);
      return {
        stock_movements: [
          {
            sort: dayRow(movement.day, [movement.kind], id),
            cells: {
              id: text(id),
              day: text(movement.day),
              kind: text(movement.kind),
              foodId: text(movement.foodId),
              food: nameOf(labels, "foods", movement.foodId),
              amount: movement.kind === "reversal" ? null : num(movement.quantity.amount),
              unit: movement.kind === "reversal" ? null : text(movement.quantity.unit),
              paid,
              currency,
              expiresOn: movement.kind === "reversal" ? null : text(movement.expiresOn),
              reverses: movement.kind === "reversal" ? text(movement.reverses) : null,
            },
          },
        ],
      };
    },
  ),
  spec(
    "weigh_ins",
    [{ name: "weigh_ins", columns: [{ key: "id", id: true }, { key: "day" }, { key: "weightKg", unit: "kg" }, { key: "bodyFatPercent", unit: "%" }, { key: "source" }, { key: "note" }] }],
    weighInFromData,
    () => null,
    (w, id) => ({
      weigh_ins: [{ sort: dayRow(w.day, [], id), cells: { id: text(id), day: text(w.day), weightKg: num(w.weightKg), bodyFatPercent: num(w.bodyFatPercent), source: text(w.source), note: text(w.note) } }],
    }),
  ),
  spec(
    "goals",
    [
      {
        name: "goals",
        columns: [{ key: "id", id: true }, { key: "kind" }, { key: "direction" }, { key: "target" }, { key: "unit" }, { key: "startValue" }, { key: "startDay" }, { key: "deadline" }, { key: "achievedOn" }],
      },
    ],
    goalFromData,
    () => null,
    (g, id) => ({
      goals: [
        {
          sort: dayRow(g.startDay, [g.kind], id),
          cells: {
            id: text(id),
            kind: text(g.kind),
            direction: text(g.direction),
            target: num(g.target),
            unit: text(g.unit),
            startValue: num(g.startValue),
            startDay: text(g.startDay),
            deadline: text(g.deadline),
            achievedOn: text(g.achievedOn),
          },
        },
      ],
    }),
  ),
  spec(
    "planned_workouts",
    [
      {
        name: "planned_workouts",
        columns: [
          { key: "id", id: true },
          { key: "day" },
          { key: "startTime" },
          { key: "title" },
          { key: "sport" },
          { key: "durationSeconds", unit: "s" },
          { key: "locked" },
          { key: "source" },
          { key: "sync" },
          { key: "externalId", id: true },
          { key: "script" },
        ],
      },
    ],
    plannedWorkoutFromData,
    () => null,
    (w, id) => ({
      planned_workouts: [
        {
          sort: dayRow(w.day, [w.startTime ?? "", ...sortText(w.title)], id),
          cells: {
            id: text(id),
            day: text(w.day),
            startTime: text(w.startTime),
            title: text(w.title),
            sport: text(w.sport),
            durationSeconds: num(w.durationSeconds),
            locked: bool(w.locked),
            source: text(w.source),
            sync: text(w.sync),
            externalId: text(w.externalId),
            script: text(w.script),
          },
        },
      ],
    }),
  ),
  spec(
    "activities",
    [
      {
        name: "activities",
        columns: [
          { key: "id", id: true },
          { key: "day" },
          { key: "startTime" },
          { key: "sport" },
          { key: "source" },
          { key: "durationSeconds", unit: "s" },
          { key: "distanceMeters", unit: "m" },
          { key: "elevationGainMeters", unit: "m" },
          { key: "avgHeartRate", unit: "bpm" },
          { key: "energyKcal", unit: "kcal" },
          { key: "external" },
          { key: "name" },
          { key: "importedValues" },
          { key: "onIntervals" },
        ],
      },
    ],
    sessionFromData,
    ({ activity: a }) => `${a.day} ${a.sport}`,
    ({ activity: a, name, edits, gone }, id) => ({
      activities: [
        {
          sort: dayRow(a.day, [sortNumber(a.startMinute ?? 0), ...sortText(a.sport)], id),
          cells: {
            id: text(id),
            day: text(a.day),
            startTime: clock(a.startMinute),
            sport: text(a.sport),
            source: text(a.source),
            durationSeconds: num(a.durationSeconds),
            distanceMeters: num(a.distanceMeters),
            elevationGainMeters: num(a.elevationGainMeters),
            avgHeartRate: num(a.avgHeartRate),
            energyKcal: num(a.energyKcal),
            external: text(a.externalId),
            name: text(name),
            // The intervals.icu value of each field the person changed; `(none)` = it had no value there.
            importedValues: text(importedValues(edits)),
            onIntervals: a.externalId === undefined ? null : bool(gone !== true),
          },
        },
      ],
    }),
  ),
  spec(
    "removed_activities",
    // Sessions taken away because intervals.icu no longer had them: recoverable for 30 days.
    [{ name: "removed_activities", columns: [{ key: "id", id: true }, { key: "removedAt" }, { key: "day" }, { key: "sport" }, { key: "name" }, { key: "durationSeconds", unit: "s" }, { key: "distanceMeters", unit: "m" }, { key: "external" }] }],
    removedSessionFromData,
    () => null,
    ({ session: { activity: a, name }, removedAt }, id) => ({
      removed_activities: [{ sort: dayRow(a.day, [], id), cells: { id: text(id), removedAt: isoInstant(removedAt), day: text(a.day), sport: text(a.sport), name: text(name), durationSeconds: num(a.durationSeconds), distanceMeters: num(a.distanceMeters), external: text(a.externalId) } }],
    }),
  ),
  spec(
    "workout_sessions",
    [
      {
        name: "workout_sessions",
        columns: [
          { key: "id", id: true },
          { key: "title" },
          { key: "started" },
          { key: "finished" },
          { key: "activeSeconds", unit: "s" },
          { key: "totalSeconds", unit: "s" },
          { key: "pausedSeconds", unit: "s" },
          { key: "restSeconds", unit: "s" },
          { key: "closeReason" },
          { key: "setsDone" },
          { key: "setsSkipped" },
          { key: "setsPartial" },
          { key: "setsNotDone" },
        ],
      },
      {
        name: "workout_sets",
        columns: [
          { key: "sessionId", id: true },
          { key: "session" },
          { key: "started" },
          { key: "position" },
          { key: "phaseKind" },
          { key: "label" },
          { key: "outcome" },
          { key: "reps" },
          { key: "loadKg", unit: "kg" },
          { key: "rir" },
          { key: "rpe" },
          { key: "seconds", unit: "s" },
          { key: "rounds" },
        ],
      },
    ],
    workoutSessionFromData,
    () => null,
    (s, id) => {
      const started = isoInstant(s.startedAtMs);
      const startedSort = started === null ? "" : started.value;
      return {
        workout_sessions: [
          {
            sort: [startedSort, id],
            cells: {
              id: text(id),
              title: text(s.title),
              started,
              finished: isoInstant(s.finishedAtMs),
              activeSeconds: num(s.activeSeconds),
              totalSeconds: num(s.totalSeconds),
              pausedSeconds: num(s.pausedSeconds),
              restSeconds: num(s.restSeconds),
              closeReason: text(s.closeReason),
              setsDone: num(s.counts.done),
              setsSkipped: num(s.counts.skipped),
              setsPartial: num(s.counts.partial),
              setsNotDone: num(s.counts.notDone),
            },
          },
        ],
        workout_sets: s.sets.map((set, index) => ({
          sort: [startedSort, id, sortNumber(index)],
          cells: {
            sessionId: text(id),
            session: text(s.title),
            started,
            position: num(index + 1),
            phaseKind: text(set.phase.kind),
            label: text(set.phase.label),
            outcome: text(set.outcome),
            reps: num(set.result?.reps),
            loadKg: num(set.result?.loadKg),
            rir: num(set.result?.rir),
            rpe: num(set.result?.rpe),
            seconds: num(set.result?.seconds),
            rounds: num(set.result?.rounds),
          },
        })),
      };
    },
  ),
  spec(
    "food_prices",
    [
      {
        name: "food_prices",
        columns: [
          { key: "id", id: true },
          { key: "foodId", id: true },
          { key: "food" },
          { key: "price" },
          { key: "currency" },
          { key: "perAmount" },
          { key: "perUnit" },
          { key: "source" },
          { key: "asOf" },
          { key: "confirmed" },
        ],
      },
    ],
    foodPriceFromData,
    () => null,
    (p, id, labels) => {
      const [price, currency] = moneyCells(p.price.money);
      return {
        food_prices: [
          {
            sort: [...sortText(nameOf(labels, "foods", p.foodId)?.value), id],
            cells: {
              id: text(id),
              foodId: text(p.foodId),
              food: nameOf(labels, "foods", p.foodId),
              price,
              currency,
              perAmount: num(p.price.per.amount),
              perUnit: text(p.price.per.unit),
              source: text(p.price.source),
              asOf: text(p.price.asOf),
              confirmed: bool(p.price.confirmed),
            },
          },
        ],
      };
    },
  ),
  spec(
    "shopping_extras",
    [{ name: "shopping_extras", columns: [{ key: "id", id: true }, { key: "name" }, { key: "expectedPrice" }, { key: "currency" }, { key: "repeatEveryDays", unit: "d" }] }],
    shoppingExtraFromData,
    (e) => e.name,
    (e, id) => {
      const [price, currency] = moneyCells(e.expectedPrice);
      return {
        shopping_extras: [{ sort: [...sortText(e.name), id], cells: { id: text(id), name: text(e.name), expectedPrice: price, currency, repeatEveryDays: num(e.repeatEveryDays) } }],
      };
    },
  ),
  spec(
    "extra_purchases",
    [{ name: "extra_purchases", columns: [{ key: "id", id: true }, { key: "extraId", id: true }, { key: "extra" }, { key: "day" }, { key: "paid" }, { key: "currency" }, { key: "paidSource" }] }],
    extraPurchaseFromData,
    () => null,
    (p, id, labels) => {
      const [paid, currency] = moneyCells(p.paid);
      return {
        extra_purchases: [{ sort: [...sortText(nameOf(labels, "shopping_extras", p.extraId)?.value), id], cells: { id: text(id), extraId: text(p.extraId), extra: nameOf(labels, "shopping_extras", p.extraId), day: text(p.day), paid, currency, paidSource: text(p.paidSource) } }],
      };
    },
  ),
  spec(
    "recurring_meals",
    [
      { name: "recurring_meals", columns: [{ key: "id", id: true }, { key: "name" }, { key: "slot" }, { key: "weekdays" }, { key: "paused" }, { key: "itemCount" }] },
      { name: "recurring_meal_items", columns: [{ key: "ruleId", id: true }, { key: "rule" }, { key: "position" }, ...refColumns] },
    ],
    recurringMealFromData,
    (r) => r.name,
    (r, id, labels) => ({
      recurring_meals: [{ sort: [...sortText(r.name), id], cells: { id: text(id), name: text(r.name), slot: text(r.slot), weekdays: text(r.weekdays.map((d) => d + 1).join(" ")), paused: bool(r.paused), itemCount: num(r.refs.length) } }],
      recurring_meal_items: r.refs.map((ref, index) => ({
        sort: [...sortText(r.name), id, sortNumber(index)],
        cells: { ruleId: text(id), rule: text(r.name), position: num(index + 1), ...refCells(ref, labels) },
      })),
    }),
  ),
  spec(
    "week_templates",
    [
      { name: "week_templates", columns: [{ key: "id", id: true }, { key: "name" }, { key: "entryCount" }] },
      {
        name: "week_template_entries",
        columns: [{ key: "templateId", id: true }, { key: "template" }, { key: "position" }, { key: "dayOffset" }, { key: "slot" }, ...refColumns],
      },
    ],
    weekTemplateFromData,
    (t) => t.name,
    (t, id, labels) => ({
      week_templates: [{ sort: [...sortText(t.name), id], cells: { id: text(id), name: text(t.name), entryCount: num(t.entries.length) } }],
      week_template_entries: t.entries.map((entry, index) => ({
        sort: [...sortText(t.name), id, sortNumber(index)],
        cells: { templateId: text(id), template: text(t.name), position: num(index + 1), dayOffset: num(entry.offset), slot: text(entry.slot), ...refCells(entry.ref, labels) },
      })),
    }),
  ),
  spec(
    "body_measurements",
    [{ name: "body_measurements", columns: [{ key: "id", id: true }, { key: "day" }, { key: "site" }, { key: "valueCm", unit: "cm" }, { key: "note" }] }],
    bodyMeasurementFromData,
    () => null,
    (m, id) => ({
      body_measurements: [{ sort: dayRow(m.day, [m.site], id), cells: { id: text(id), day: text(m.day), site: text(m.site), valueCm: num(m.value), note: text(m.note) } }],
    }),
  ),
  spec(
    "health_measurements",
    [
      { name: "blood_pressure", columns: [{ key: "id", id: true }, { key: "day" }, { key: "time" }, { key: "systolic", unit: "mmHg" }, { key: "diastolic", unit: "mmHg" }, { key: "pulse", unit: "bpm" }, { key: "note" }, { key: "attachment" }] },
      { name: "blood_glucose", columns: [{ key: "id", id: true }, { key: "day" }, { key: "time" }, { key: "moment" }, { key: "value" }, { key: "unit" }, { key: "rangeLow" }, { key: "rangeHigh" }, { key: "note" }, { key: "attachment" }] },
      { name: "lab_results", columns: [{ key: "id", id: true }, { key: "day" }, { key: "time" }, { key: "test" }, { key: "bound" }, { key: "value" }, { key: "unit" }, { key: "rangeLow" }, { key: "rangeHigh" }, { key: "note" }, { key: "attachment" }] },
    ],
    healthMeasureFromData,
    () => null,
    (m, id) => {
      const common = { id: text(id), day: text(m.day), time: text(m.time), note: text(m.note), attachment: text(m.attachment) };
      const at = m.time ?? "";
      if (m.kind === "pressure") return { blood_pressure: [{ sort: dayRow(m.day, [at], id), cells: { ...common, systolic: num(m.systolic), diastolic: num(m.diastolic), pulse: num(m.pulse) } }] };
      if (m.kind === "glucose") return { blood_glucose: [{ sort: dayRow(m.day, [at], id), cells: { ...common, moment: text(m.moment), value: num(m.value), unit: text(m.unit), rangeLow: num(m.range?.low), rangeHigh: num(m.range?.high) } }] };
      return {
        lab_results: m.results.map((r) => ({
          sort: dayRow(m.day, [at, ...sortText(r.name), r.unit], id),
          cells: { ...common, test: text(r.name), bound: text(r.bound), value: num(r.value), unit: text(r.unit === "" ? null : r.unit), rangeLow: num(r.range?.low), rangeHigh: num(r.range?.high) },
        })),
      };
    },
  ),
  spec(
    "run_tests",
    [{ name: "run_tests", columns: [{ key: "id", id: true }, { key: "day" }, { key: "kind" }, { key: "durationSeconds", unit: "s" }, { key: "distanceMeters", unit: "m" }, { key: "note" }] }],
    runTestFromData,
    () => null,
    (t, id) => ({
      run_tests: [{ sort: dayRow(t.day, [t.kind], id), cells: { id: text(id), day: text(t.day), kind: text(t.kind), durationSeconds: num(t.durationSeconds), distanceMeters: num(t.distanceMeters), note: text(t.note) } }],
    }),
  ),
  spec(
    "progress_photos",
    [{ name: "progress_photos", columns: [{ key: "id", id: true }, { key: "day" }, { key: "view" }, { key: "bytes" }] }],
    progressPhotoFromData,
    () => null,
    (p, id) => ({
      progress_photos: [{ sort: dayRow(p.day, [p.view], id), cells: { id: text(id), day: text(p.day), view: text(p.view), bytes: num(p.bytes) } }],
    }),
  ),
  spec(
    "personal_records",
    [{ name: "personal_records", columns: [{ key: "id", id: true }, { key: "day" }, { key: "subject" }, { key: "kind" }, { key: "value" }, { key: "unit" }, { key: "context" }] }],
    personalRecordFromData,
    () => null,
    (r, id) => ({
      personal_records: [{ sort: dayRow(r.day, [r.subject, r.kind], id), cells: { id: text(id), day: text(r.day), subject: text(r.subject), kind: text(r.kind), value: num(r.value), unit: text(r.unit), context: text(r.context) } }],
    }),
  ),
  spec(
    "supplements",
    [{ name: "supplements", columns: [{ key: "id", id: true }, { key: "name" }, { key: "dose" }, { key: "times" }, { key: "days" }, { key: "stock" }, { key: "stockCountedOn" }, { key: "withFood" }, { key: "active" }, { key: "since" }] }],
    supplementFromData,
    (s) => s.name,
    (s, id) => ({
      supplements: [
        { sort: [...sortText(s.name), id], cells: { id: text(id), name: text(s.name), dose: text(s.dose), times: text(s.times.join(" ")), days: text(s.days.length === 0 ? null : s.days.join(" ")), stock: num(s.stock), stockCountedOn: text(s.stockCountedOn), withFood: bool(s.withFood), active: bool(s.active), since: text(s.since) } },
      ],
    }),
  ),
  spec(
    "meal_times",
    [{ name: "meal_times", columns: [{ key: "meal" }, { key: "time" }] }],
    mealTimesFromData,
    () => null,
    (m) => ({
      meal_times: (["b", "l", "d", "bed"] as const).map((meal, i) => ({ sort: [String(i)], cells: { meal: text(meal), time: text(m[meal]) } })),
    }),
  ),
  spec(
    "supplement_intakes",
    [{ name: "supplement_intakes", columns: [{ key: "id", id: true }, { key: "supplementId", id: true }, { key: "supplement" }, { key: "day" }, { key: "slot" }, { key: "takenAt" }] }],
    supplementIntakeFromData,
    () => null,
    (i, id, labels) => ({
      supplement_intakes: [
        { sort: dayRow(i.day, [...sortText(nameOf(labels, "supplements", i.supplementId)?.value), i.slot], id), cells: { id: text(id), supplementId: text(i.supplementId), supplement: nameOf(labels, "supplements", i.supplementId), day: text(i.day), slot: text(i.slot), takenAt: text(i.takenAt) } },
      ],
    }),
  ),
  spec(
    "daily_wellness",
    [
      {
        name: "daily_wellness",
        columns: [
          { key: "id", id: true }, { key: "day" }, { key: "restingHeartRate", unit: "bpm" }, { key: "hrv", unit: "ms" }, { key: "sleepMinutes", unit: "min" },
          { key: "waterMl", unit: "ml" }, { key: "doms" }, { key: "mood" }, { key: "energy" }, { key: "stress" }, { key: "productivity" }, { key: "sleepQuality" }, { key: "note" },
        ],
      },
    ],
    dailyWellnessFromData,
    () => null,
    (w, id) => ({
      daily_wellness: [
        {
          sort: dayRow(w.day, [], id),
          cells: {
            id: text(id), day: text(w.day), restingHeartRate: num(w.restingHeartRate?.value), hrv: num(w.hrv?.value), sleepMinutes: num(w.sleepMinutes?.value),
            waterMl: num(w.waterMl?.value), doms: num(w.doms?.value), mood: num(w.mood?.value), energy: num(w.energy?.value), stress: num(w.stress?.value),
            productivity: num(w.productivity?.value), sleepQuality: num(w.sleepQuality?.value), note: text(w.note),
          },
        },
      ],
    }),
  ),
  spec(
    "custom_exercises",
    [{ name: "custom_exercises", columns: [{ key: "id", id: true }, { key: "name" }, { key: "equipment" }, { key: "muscles" }, { key: "note" }] }],
    customExerciseFromData,
    () => null,
    (e, id) => ({
      custom_exercises: [{ sort: [...sortText(e.name), id], cells: { id: text(id), name: text(e.name), equipment: text(e.equipment), muscles: text(e.muscles.length === 0 ? null : e.muscles.join(" ")), note: text(e.note) } }],
    }),
  ),
  spec(
    "journal_entries",
    [{ name: "journal_entries", columns: [{ key: "id", id: true }, { key: "day" }, { key: "time" }, { key: "text" }, { key: "tags" }] }],
    journalEntryFromData,
    () => null,
    (e, id) => ({
      journal_entries: [{ sort: dayRow(e.day, [e.time ?? "", ...sortText(e.text)], id), cells: { id: text(id), day: text(e.day), time: text(e.time), text: text(e.text), tags: text(e.tags.length === 0 ? null : e.tags.join(" ")) } }],
    }),
  ),
  spec(
    "gear_items",
    [{ name: "gear_items", columns: [{ key: "id", id: true }, { key: "name" }, { key: "kind" }, { key: "sports" }, { key: "startMeters" }, { key: "startSeconds" }, { key: "since" }, { key: "retiredOn" }, { key: "limitMeters" }, { key: "limitSeconds" }, { key: "note" }] }],
    gearFromData,
    (g) => g.name,
    (g, id) => ({
      gear_items: [{ sort: [...sortText(g.name), id], cells: { id: text(id), name: text(g.name), kind: text(g.kind), sports: text(g.sports.length === 0 ? null : g.sports.join(" ")), startMeters: num(g.startMeters), startSeconds: num(g.startSeconds), since: text(g.since), retiredOn: text(g.retiredOn), limitMeters: num(g.limitMeters), limitSeconds: num(g.limitSeconds), note: text(g.note) } }],
    }),
  ),
  spec(
    "gear_uses",
    [{ name: "gear_uses", columns: [{ key: "id", id: true }, { key: "gearId", id: true }, { key: "gear" }, { key: "activityId", id: true }, { key: "activity" }] }],
    gearUseFromData,
    () => null,
    (u, id, labels) => ({
      gear_uses: [{ sort: [...sortText(nameOf(labels, "gear_items", u.gearId)?.value), nameOf(labels, "activities", u.activityId)?.value ?? "", id], cells: { id: text(id), gearId: text(u.gearId), gear: nameOf(labels, "gear_items", u.gearId), activityId: text(u.activityId), activity: nameOf(labels, "activities", u.activityId) } }],
    }),
  ),
  spec(
    "session_efforts",
    // The id IS the id of the session it describes: a row of `activities` or of `workout_sessions`. `activity` is empty for the second.
    [{ name: "session_efforts", columns: [{ key: "id", id: true }, { key: "activity" }, { key: "rpe" }] }],
    sessionEffortFromData,
    () => null,
    (e, id, labels) => ({ session_efforts: [{ sort: [nameOf(labels, "activities", id)?.value ?? "", id], cells: { id: text(id), activity: nameOf(labels, "activities", id), rpe: num(e.rpe) } }] }),
  ),
  spec(
    "soreness_days",
    // One column per group: empty = not sore (or not asked), 1..3 = light/moderate/strong. A day with a row was answered, unless `groupsKnown` is
    // "no": then the row only carries the old overall 0..10 reading (`overall`) and the group columns say nothing.
    [{ name: "soreness_days", columns: [{ key: "id", id: true }, { key: "day" }, ...SORENESS_GROUPS.map((g) => ({ key: g })), { key: "overall" }, { key: "groupsKnown" }] }],
    sorenessDayFromData,
    () => null,
    (s, id) => ({
      soreness_days: [{ sort: dayRow(s.day, [], id), cells: { id: text(id), day: text(s.day), ...Object.fromEntries(SORENESS_GROUPS.map((g) => [g, num(s.groups[g])])), overall: num(s.overall), groupsKnown: text(s.groupsKnown ? null : "no") } }],
    }),
  ),
  spec(
    "daily_steps",
    [{ name: "daily_steps", columns: [{ key: "id", id: true }, { key: "day" }, { key: "steps" }] }],
    dailyStepsFromData,
    () => null,
    (s, id) => ({ daily_steps: [{ sort: dayRow(s.day, [], id), cells: { id: text(id), day: text(s.day), steps: num(s.steps) } }] }),
  ),
  spec(
    "profile",
    [
      {
        name: "profile",
        columns: [
          { key: "id", id: true }, { key: "sex" }, { key: "birthDate" }, { key: "declaredAge", unit: "years" }, { key: "declaredAgeOn" },
          { key: "heightCm", unit: "cm" }, { key: "heightProvenance" }, { key: "activityLevel" }, { key: "energyOffsetKcal", unit: "kcal" },
        ],
      },
    ],
    profileFromData,
    () => null,
    (p, id) => {
      const birth = p.birth;
      return {
        profile: [
          {
            sort: [id],
            cells: {
              id: text(id), sex: text(p.sex?.value), birthDate: text(birth?.kind === "date" ? birth.date : null),
              declaredAge: num(birth?.kind === "age" ? birth.years : null), declaredAgeOn: text(birth?.kind === "age" ? birth.on : null),
              heightCm: num(p.height?.value), heightProvenance: text(p.height?.provenance), activityLevel: text(p.activityLevel?.value),
              energyOffsetKcal: num(p.energyOffsetKcal),
            },
          },
        ],
      };
    },
  ),
  spec(
    "nutrition_targets",
    [
      {
        name: "nutrition_targets",
        columns: [
          { key: "id", id: true }, { key: "kcalMin", unit: "kcal" }, { key: "kcalMax", unit: "kcal" }, { key: "kcalSource" },
          { key: "proteinMin", unit: "g" }, { key: "proteinMax", unit: "g" }, { key: "carbsMin", unit: "g" }, { key: "carbsMax", unit: "g" },
          { key: "fatMin", unit: "g" }, { key: "fatMax", unit: "g" },
        ],
      },
    ],
    nutritionTargetsFromData,
    () => null,
    (t, id) => ({
      nutrition_targets: [
        {
          sort: [id],
          cells: {
            id: text(id), kcalMin: num(t.limits.kcal?.min), kcalMax: num(t.limits.kcal?.max), kcalSource: text(t.kcalSource),
            proteinMin: num(t.limits.protein?.min), proteinMax: num(t.limits.protein?.max), carbsMin: num(t.limits.carbs?.min), carbsMax: num(t.limits.carbs?.max),
            fatMin: num(t.limits.fat?.min), fatMax: num(t.limits.fat?.max),
          },
        },
      ],
    }),
  ),
  spec(
    "fill_preferences",
    [
      { name: "fill_preferences", columns: [{ key: "meal" }, { key: "sharePercent", unit: "%" }] },
      { name: "fill_preference_settings", columns: [{ key: "setting" }, { key: "value" }] },
    ],
    fillPreferencesFromData,
    () => null,
    (preferences) => ({
      fill_preferences: Object.entries(preferences.shares).map(([meal, share]) => ({ sort: [...sortText(meal)], cells: { meal: text(meal), sharePercent: num(share) } })),
      fill_preference_settings: [
        ...(preferences.ignorePantry === true ? [["ignorePantry", "true"] as const] : []),
        ...(preferences.maxConsecutiveDays === undefined ? [] : [["maxConsecutiveDays", String(preferences.maxConsecutiveDays)] as const]),
        ...(preferences.skippedMeals ?? []).map((meal) => ["skippedMeal", meal] as const),
      ].map(([setting, value]) => ({ sort: [...sortText(setting), ...sortText(value)], cells: { setting: text(setting), value: text(value) } })),
    }),
  ),
  spec(
    "food_marks",
    [{ name: "food_marks", columns: [{ key: "refId", id: true }, { key: "item" }, { key: "kind" }, { key: "mark" }] }],
    foodMarkFromData,
    () => null,
    (m, id, labels) => ({
      food_marks: [{ sort: [m.kind, m.mark, id], cells: { refId: text(id), item: text(labels.get(id)), kind: text(m.kind), mark: text(m.mark) } }],
    }),
  ),
  spec(
    "script_references",
    // One row per reference value that is set, with the unit it is written in; an unknown one has no row.
    [{ name: "script_references", columns: [{ key: "reference" }, { key: "value" }, { key: "unit" }] }],
    scriptReferencesFromData,
    () => null,
    (refs) => ({
      script_references: SCRIPT_REFERENCE_KEYS.flatMap((key) => {
        const value = refs[key];
        return value === undefined ? [] : [{ sort: [key], cells: { reference: text(key), value: num(value), unit: text(REFERENCE_UNITS[key]) } }];
      }),
    }),
  ),
  spec(
    "food_micros",
    // One row per value, because each has its own source; an unknown nutrient has no row, never a 0.
    [{ name: "food_micros", columns: [{ key: "foodId", id: true }, { key: "food" }, { key: "nutrient" }, { key: "per100" }, { key: "unit" }, { key: "source" }] }],
    foodMicrosFromData,
    () => null,
    (micros, _id, labels) => ({
      food_micros: MICRO_KEYS.flatMap((key) => {
        const entry = micros.per100[key];
        if (entry === undefined) return [];
        const food = nameOf(labels, "foods", micros.foodId);
        return [{ sort: [...sortText(food?.value), micros.foodId, key], cells: { foodId: text(micros.foodId), food, nutrient: text(key), per100: num(entry.value), unit: text(MICRO_UNITS[key]), source: text(entry.source) } }];
      }),
    }),
  ),
  spec(
    "spending_settings",
    [{ name: "spending_settings", columns: [{ key: "every" }, { key: "amount" }, { key: "currency" }] }],
    spendBudgetFromData,
    () => null,
    (budget) => {
      const [amount, currency] = moneyCells(budget.amount);
      return { spending_settings: [{ sort: [], cells: { every: text(budget.every), amount, currency } }] };
    },
  ),
  spec(
    "scale_measurements",
    [
      {
        name: "scale_measurements",
        columns: [
          { key: "id", id: true }, { key: "day" }, { key: "minuteOfDay" }, { key: "weightKg", unit: "kg" }, { key: "impedance50kHz", unit: "ohm" }, { key: "impedance250kHz", unit: "ohm" },
          { key: "standard" }, { key: "nonStandardReason" }, { key: "note" },
        ],
      },
    ],
    scaleMeasurementFromData,
    () => null,
    (m, id) => ({
      scale_measurements: [
        {
          sort: dayRow(m.day, [sortNumber(m.minuteOfDay)], id),
          cells: {
            id: text(id), day: text(m.day), minuteOfDay: num(m.minuteOfDay), weightKg: num(m.weightKg), impedance50kHz: num(m.impedance50kHzOhm), impedance250kHz: num(m.impedance250kHzOhm),
            standard: bool(m.standard), nonStandardReason: text(m.nonStandardReason), note: text(m.note),
          },
        },
      ],
    }),
  ),
  spec(
    "body_composition_settings",
    [
      { name: "body_composition_settings", columns: [{ key: "estimateEnabled" }] },
      // The same table as the references' own records below: an older settings record (version 1 or 2) still holds its references until the app migrates them.
      { name: "body_composition_references", columns: [{ key: "id", id: true }, { key: "day" }, { key: "bodyFatPercent", unit: "%" }, { key: "source" }] },
    ],
    bodyCompositionSettingsFromData,
    () => null,
    (s) => ({
      body_composition_settings: [
        {
          sort: [],
          cells: { estimateEnabled: bool(s.estimateEnabled) },
        },
      ],
      body_composition_references: s.references.map((r) => ({
        sort: dayRow(r.day, [], r.id),
        cells: { id: text(r.id), day: text(r.day), bodyFatPercent: num(r.bodyFatPercent), source: text(r.source) },
      })),
    }),
  ),
  spec(
    "body_composition_references",
    [{ name: "body_composition_references", columns: [{ key: "id", id: true }, { key: "day" }, { key: "bodyFatPercent", unit: "%" }, { key: "source" }] }],
    bodyCompositionReferenceFromData,
    () => null,
    (r) => ({
      body_composition_references: [{ sort: dayRow(r.day, [], r.id), cells: { id: text(r.id), day: text(r.day), bodyFatPercent: num(r.bodyFatPercent), source: text(r.source) } }],
    }),
  ),
];

/** Collections that are bookkeeping, not data the person would open in a spreadsheet: they have no table on purpose (the coverage test lists them). */
export const EXPORT_EXCLUDED_COLLECTIONS: readonly string[] = ["record_dismissals"];

/** The collections that have tables, in the order of the output. */
export const EXPORT_COLLECTIONS: readonly string[] = SPECS.map((s) => s.collection);

/** Every table name, in the order of the output. */
export const EXPORT_TABLES: readonly string[] = [...new Set(SPECS.flatMap((s) => s.tables.map((t) => t.name)))];

// ---------------------------------------------------------------- exportTables

const oneLine = (reason: string): string => reason.replace(/\s+/g, " ").trim();

/** By code unit: the same order on every machine and in every locale. */
function compareSort(a: readonly string[], b: readonly string[]): number {
  const length = a.length < b.length ? a.length : b.length;
  for (let i = 0; i < length; i += 1) {
    const x = a[i] as string;
    const y = b[i] as string;
    if (x !== y) return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

/**
 * Tables for every collection of the domain, from the records of the store (live and deleted alike: tombstones are
 * dropped here). The input is not changed. Records of collections without a table are ignored.
 */
export function exportTables(records: readonly StoredRecord[], options: ExportOptions): ExportResult {
  const includeIds = options.includeIds === true;
  const skipped: SkippedRecord[] = [];
  const labels = new Map<string, string>();
  const read = new Map<string, { id: string; value: ReadOk }[]>();

  // Records in a fixed order, so that `skipped` and the labels do not depend on the order of the input.
  const live = records
    .filter((record) => !record.deleted)
    .slice()
    .sort((a, b) => (a.collection !== b.collection ? (a.collection < b.collection ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const collectionSpec of SPECS) {
    const items: { id: string; value: ReadOk }[] = [];
    for (const record of live) {
      if (record.collection !== collectionSpec.collection) continue;
      let made: Result<ReadOk, string>;
      try {
        made = collectionSpec.read(record.data, record.id);
      } catch (cause) {
        made = { ok: false, error: cause instanceof Error ? cause.message : "unreadable record" };
      }
      if (!made.ok) {
        skipped.push({ collection: record.collection, id: record.id, reason: oneLine(made.error) });
        continue;
      }
      if (made.value.label !== null) labels.set(labelKey(record.collection, record.id), made.value.label);
      items.push({ id: record.id, value: made.value });
    }
    read.set(collectionSpec.collection, items);
  }

  // A table may be fed by more than one collection (the body-composition references: their own records, and the ones an older
  // settings record still holds); its rows are then merged and sorted together, in the position of the first one.
  const order: string[] = [];
  const columnsOf = new Map<string, TableSpec>();
  const draftsOf = new Map<string, DraftRow[]>();
  for (const collectionSpec of SPECS) {
    for (const table of collectionSpec.tables) {
      if (!columnsOf.has(table.name)) {
        order.push(table.name);
        columnsOf.set(table.name, table);
        draftsOf.set(table.name, []);
      }
    }
    for (const item of read.get(collectionSpec.collection) ?? []) {
      for (const [table, rows] of Object.entries(item.value.rows(labels))) draftsOf.get(table)?.push(...rows);
    }
  }
  const tables: ExportTable[] = order.map((name) => {
    const table = columnsOf.get(name) as TableSpec;
    const shown = table.columns.filter((column) => includeIds || column.id !== true);
    const rows = (draftsOf.get(name) ?? []).slice().sort((a, b) => compareSort(a.sort, b.sort));
    return {
      name,
      columns: shown.map((column) => ({ key: column.key, header: options.header(name, column.key), unit: column.unit ?? null })),
      rows: rows.map((row) => shown.map((column) => row.cells[column.key] ?? null)),
    };
  });
  return { tables, skipped };
}

// ---------------------------------------------------------------- toCsv

export interface CsvOptions {
  /** Field delimiter: `;` for an Excel set to Italian (decimal comma), `,` otherwise. */
  readonly delimiter: "," | ";";
  /** Decimal separator of the number cells. */
  readonly decimal: "." | ",";
  /** Write the UTF-8 byte order mark first, which Excel needs to read accents. */
  readonly bom?: boolean;
}

/**
 * Characters that make a spreadsheet read a text cell as a formula (OWASP, CSV injection): `=` `+` `-` `@`, tab and
 * carriage return. A text cell that starts with one of them is written with a leading apostrophe, which Excel,
 * LibreOffice and Google Sheets show as plain text.
 */
const FORMULA_STARTS = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * The exact rule:
 *  - an empty cell is an empty field;
 *  - a NUMBER cell (canonical decimal text, `-?digits[.digits]`, produced from a real number or from cents) is
 *    written as it is, with the decimal separator of the options: a legitimate negative number keeps its minus sign
 *    and is a number to the spreadsheet;
 *  - a TEXT cell is written as text; if it starts with `= + - @ TAB CR` it gets a leading apostrophe, so `-5` typed as
 *    text, `=SUM(A1)` and `@cmd` are never a number or a formula;
 *  - a "number" cell whose text is not canonical is not trusted: it is treated as text.
 * Every field is then quoted when it holds the delimiter, a double quote, a line break; quotes are doubled.
 */
function field(cell: Cell, options: CsvOptions): string {
  if (cell === null) return "";
  let value: string;
  if (cell.kind === "number" && NUMBER_PATTERN.test(cell.value)) {
    value = options.decimal === "." ? cell.value : cell.value.replace(".", options.decimal);
  } else {
    value = FORMULA_STARTS.has(cell.value.charAt(0)) ? `'${cell.value}` : cell.value;
  }
  return value.includes(options.delimiter) || /["\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** One table as CSV (RFC 4180: CRLF between records, one header row, no trailing blank record). */
export function toCsv(table: ExportTable, options: CsvOptions): string {
  const records: string[] = [];
  records.push(table.columns.map((column) => field(text(column.header), options)).join(options.delimiter));
  for (const row of table.rows) records.push(row.map((cell) => field(cell, options)).join(options.delimiter));
  // A record that would be a single empty field would be read as a blank line: RFC 4180 writes it as "".
  const lines = table.columns.length === 1 ? records.map((line) => (line === "" ? '""' : line)) : records;
  return `${options.bom === true ? "﻿" : ""}${lines.join("\r\n")}\r\n`;
}
