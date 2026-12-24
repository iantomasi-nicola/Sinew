import { z } from "zod";
import { BUDGET_PERIODS, createSpendBudget, ok, type Result, type SpendBudget } from "@sinew/domain";
import { fail, moneyFrom, MoneyDataSchema, moneyTo, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the food budget (`spending_settings`): ONE record per user under a fixed id, with the amount and the period it is for.
 * «No budget» is the absence of the record; an amount of zero is refused. It syncs and is exported like any other.
 */

export const SPENDING_SETTINGS_COLLECTION = "spending_settings";
/** The id of the one record. Fixed forever. */
export const SPENDING_SETTINGS_ID = "5e1f0000-0000-4000-8000-000000000004";

const SpendingSettingsDataSchema = z.object({ every: z.enum(BUDGET_PERIODS), amount: MoneyDataSchema });

export function spendBudgetFromData(data: unknown): Result<SpendBudget, string> {
  const parsed = parseWith(SpendingSettingsDataSchema, data);
  if (!parsed.ok) return parsed;
  const amount = moneyFrom("amount", parsed.value.amount);
  if (!amount.ok) return amount;
  const made = createSpendBudget(parsed.value.every, amount.value);
  return made.ok ? made : fail("amount", made.error);
}

export function spendBudgetToData(budget: SpendBudget): Json {
  return { every: budget.every, amount: moneyTo(budget.amount) };
}

/** The budget among the records of the store: `null` when there is none, an error when the record is there but cannot be read. */
export function findSpendBudget(records: readonly StoredRecord[]): Result<SpendBudget | null, string> {
  const record = records.find((r) => r.collection === SPENDING_SETTINGS_COLLECTION && r.id === SPENDING_SETTINGS_ID);
  return record === undefined || record.deleted ? ok(null) : spendBudgetFromData(record.data);
}

export const SPENDING_SETTINGS_COLLECTION_SCHEMAS: CollectionSchemas = { [SPENDING_SETTINGS_COLLECTION]: viaFactory(spendBudgetFromData) };
