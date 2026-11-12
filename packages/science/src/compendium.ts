import { COMPENDIUM_2024_RAW, CompendiumTableSchema, type CompendiumEntry, type CompendiumSport, type CompendiumTable } from "./compendium-2024";
import { eat } from "./energy";
import { invalid, ok, quantity, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

/*
  SCI-EN-04, Compendium branch: the energy of a session from the MET of its Compendium code (docs/SCIENTIFIC_METHODS.md).
  The code is chosen from the sport and, when the session has a distance, from its mean speed; without a speed the effort is
  unknown, so the session takes the activity's typical code and carries the range of its lightest and hardest codes.
  Standard METs are population means: the individual error is wide and not quantified by the Compendium, so every value
  is `estimated` with low confidence. The recovery after exercise (EPOC) is not included (registry, SCI-EN-04).
*/

/** 1 mph in m/s (exact, from 1 mile = 1609.344 m). */
export const MPH_IN_MS = 0.44704;
/** 1 yard in metres (exact). */
export const YARD_IN_M = 0.9144;

let cached: Result<CompendiumTable> | undefined;

/** The validated table. A table that fails its schema switches the branch off with the reason, never with a guessed value. */
export function compendiumTable(): Result<CompendiumTable> {
  if (cached === undefined) {
    const parsed = CompendiumTableSchema.safeParse(COMPENDIUM_2024_RAW);
    cached = parsed.success
      ? ok(parsed.data)
      : invalid(parsed.error.issues.map((i) => ({ field: `compendium.${i.path.join(".")}`, code: "source_invalid" as const, message: i.message })));
  }
  return cached;
}

export type MetChoice =
  /** The code matches the session's mean speed. */
  | { readonly basis: "speed"; readonly entry: CompendiumEntry }
  /** No speed: the typical code, between the lightest and the hardest of the activity. */
  | { readonly basis: "typical"; readonly entry: CompendiumEntry; readonly low: CompendiumEntry; readonly high: CompendiumEntry }
  /** The mean speed is above the last code of the table: no value. */
  | { readonly basis: "out-of-table"; readonly speed: number; readonly unit: "mph" | "yd/min" };

/** The Compendium code for a session. `distanceM` is used only for sports whose codes are by speed. */
export function compendiumMet(input: { readonly sport: CompendiumSport; readonly durationMin: number; readonly distanceM?: number }): Result<MetChoice> {
  const table = compendiumTable();
  if (table.status === "invalid") return table;
  const c = new Checker();
  c.positive("durationMin", input.durationMin, 1440, "min");
  if (input.distanceM !== undefined) c.range("distanceM", input.distanceM, 0, 300000, "m");
  if (c.issues.length > 0) return invalid(c.issues);
  const byCode = new Map(table.value.entries.map((e) => [e.code, e]));
  const entry = (code: string): CompendiumEntry => {
    const found = byCode.get(code);
    // The schema guarantees every code a rule names is in the table.
    if (found === undefined) throw new Error(`Compendium code ${code} missing after validation`);
    return found;
  };
  const rule = table.value.rules.find((r) => r.sport === input.sport);
  if (rule === undefined) return invalid([{ field: "sport", code: "out_of_range", message: `no Compendium rule for ${input.sport}` }]);
  if (rule.speed !== undefined && input.distanceM !== undefined && input.distanceM > 0) {
    const metresPerMin = input.distanceM / input.durationMin;
    const speed = rule.speed.unit === "mph" ? metresPerMin / 60 / MPH_IN_MS : metresPerMin / YARD_IN_M;
    if (rule.speed.max !== null && speed >= rule.speed.max) return ok({ basis: "out-of-table", speed, unit: rule.speed.unit });
    let code = rule.speed.bands[0]?.code ?? rule.typical;
    for (const band of rule.speed.bands) if (speed >= band.from) code = band.code;
    return ok({ basis: "speed", entry: entry(code) });
  }
  return ok({ basis: "typical", entry: entry(rule.typical), low: entry(rule.low), high: entry(rule.high) });
}

export interface CompendiumEnergy {
  readonly choice: Exclude<MetChoice, { readonly basis: "out-of-table" }>;
  readonly gross: Quantity<"kcal">;
  /** Net of the individual resting cost; with an unknown effort, `uncertainty` is the range of the lightest and hardest codes. */
  readonly net: Quantity<"kcal">;
}

/**
 * SCI-EN-04 with a Compendium code: gross = MET * W * t[h], net = gross - RMR/24 * t[h] (the `eat` formula).
 * `null` when the speed is beyond the table. `enabled` is the registry switch: the caller owns it.
 */
export function compendiumEnergy(
  input: { readonly sport: CompendiumSport; readonly durationMin: number; readonly distanceM?: number; readonly weightKg: number; readonly rmrKcalPerDay: number },
  options: { readonly enabled: boolean },
): Result<CompendiumEnergy | null> {
  if (options.enabled !== true) return invalid([{ field: "enabled", code: "method_disabled", message: "the Compendium table is switched off" }]);
  const choice = compendiumMet(input);
  if (choice.status === "invalid") return choice;
  if (choice.value.basis === "out-of-table") return ok(null);
  const energy = (met: number) => eat({ met, weightKg: input.weightKg, durationMin: input.durationMin, rmrKcalPerDay: input.rmrKcalPerDay });
  const main = energy(choice.value.entry.met);
  if (main.status === "invalid") return main;
  const { gross, net } = main.value;
  if (choice.value.basis === "speed") {
    return ok({ choice: choice.value, gross: { ...gross, confidence: "low" }, net: { ...net, confidence: "low" } });
  }
  const low = energy(choice.value.low.met);
  const high = energy(choice.value.high.met);
  if (low.status === "invalid") return low;
  if (high.status === "invalid") return high;
  const band = (q: Quantity<"kcal">, lo: Quantity<"kcal">, hi: Quantity<"kcal">) =>
    quantity(q.value, "kcal", "estimated", q.method, { confidence: "low", uncertainty: { kind: "range", low: lo.value, high: hi.value } });
  return ok({ choice: choice.value, gross: band(gross, low.value.gross, high.value.gross), net: band(net, low.value.net, high.value.net) });
}
