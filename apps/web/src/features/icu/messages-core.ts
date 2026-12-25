import type { Catalog } from "../../i18n/catalog";

/** The texts the first visit needs (Today and the shell); the rest of this feature's texts load with its screens (see `messages.ts`). */
export const ICU_CORE_IT = {
  "sport.running": "Corsa",
  "sport.cycling": "Bici",
  "sport.swimming": "Nuoto",
  "sport.walking": "Camminata",
  "sport.hiking": "Escursione",
  "sport.strength": "Forza",
  "sport.rowing": "Remo",
  "sport.calisthenics": "Calisthenics",
  "unit.min": "min",
  "unit.km": "km",
  "unit.m": "m",
  "unit.kg": "kg",
  "unit.bpm": "bpm",
  "unit.ms": "ms",
  "unit.steps": "passi",
  "unreadable": "{count} righe illeggibili: sono state messe da parte.",
} as const;

export type IcuCoreKey = keyof typeof ICU_CORE_IT;

export const ICU_CORE_EN: Record<IcuCoreKey, string> = {
  "sport.running": "Running",
  "sport.cycling": "Cycling",
  "sport.swimming": "Swimming",
  "sport.walking": "Walking",
  "sport.hiking": "Hiking",
  "sport.strength": "Strength",
  "sport.rowing": "Rowing",
  "sport.calisthenics": "Calisthenics",
  "unit.min": "min",
  "unit.km": "km",
  "unit.m": "m",
  "unit.kg": "kg",
  "unit.bpm": "bpm",
  "unit.ms": "ms",
  "unit.steps": "steps",
  "unreadable": "{count} unreadable rows were set aside.",
};

export const ICU_CORE: Catalog<IcuCoreKey> = { it: ICU_CORE_IT, en: ICU_CORE_EN };

/** The sport as a word; one the catalog does not know stays as intervals.icu names it. */
export function sportKey(sport: string): IcuCoreKey | null {
  const key = `sport.${sport}`;
  return key in ICU_CORE_IT ? (key as IcuCoreKey) : null;
}
