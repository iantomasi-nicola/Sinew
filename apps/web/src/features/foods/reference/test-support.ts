import { err, ok, type CarbsOfRecord, type Result } from "@sinew/domain";
import type { ReferenceCandidate, ReferenceClient, ReferenceError } from "./usda";

/** A reference database that answers from a script: no network. Used by the tests of this feature and of the sheet. */
export interface FakeReference extends ReferenceClient {
  readonly searches: string[];
  /** The answer to every search: records, or a failure. */
  answer: readonly ReferenceCandidate[] | ReferenceError;
  demo: boolean;
  /** The density asked for, by record id. */
  readonly densities: string[];
  /** The answer to a density question: g/ml, `null` (the record does not say), or a failure. */
  density_answer: number | null | ReferenceError;
  /** The ids asked for in each reading of the carbohydrates. */
  readonly rereads: (readonly string[])[];
  /** The records the database has for those readings, or a failure. */
  records: ReadonlyMap<string, CarbsOfRecord> | ReferenceError;
}

export function fakeReference(answer: FakeReference["answer"] = []): FakeReference {
  const fake: FakeReference = {
    searches: [],
    answer,
    demo: false,
    densities: [],
    density_answer: null,
    rereads: [],
    records: new Map(),
    async carbs(ids) {
      fake.rereads.push(ids);
      return fake.records instanceof Map ? ok(fake.records as ReadonlyMap<string, CarbsOfRecord>) : err(fake.records as ReferenceError);
    },
    async density(id): Promise<Result<number | null, ReferenceError>> {
      fake.densities.push(id);
      const answer = fake.density_answer;
      return answer === null || typeof answer === "number" ? ok(answer) : err(answer);
    },
    async usesDemoKey() {
      return fake.demo;
    },
    async search(query): Promise<Result<readonly ReferenceCandidate[], ReferenceError>> {
      fake.searches.push(query);
      return Array.isArray(fake.answer) ? ok(fake.answer as readonly ReferenceCandidate[]) : err(fake.answer as ReferenceError);
    },
  };
  return fake;
}

/** The record of the real Greek yogurt (FoodData Central 330137, Foundation), values per 100 g as the database prints them. */
export const GREEK_YOGURT: ReferenceCandidate = {
  id: "330137",
  name: "Yogurt, Greek, plain, nonfat",
  dataType: "Foundation",
  per100: { kcal: 61, protein: 10.3, carbs: 3.64, fat: 0.37, sugars: 3.27, saturated: 0.108, salt: 0.09 },
  derived: ["carbs-may-include-fibre", "salt-from-sodium"],
  micros: {},
};

export const GREEK_YOGURT_CHOBANI: ReferenceCandidate = {
  id: "171312",
  name: "Yogurt, Greek, nonfat, plain, CHOBANI",
  dataType: "SR Legacy",
  per100: { kcal: 54, protein: 9.53, carbs: 3.23, fat: 0.24, fibre: 0.2, saturated: 0.145, salt: 0.093 },
  derived: ["carbs-net-of-fibre", "salt-from-sodium"],
  micros: {},
};
