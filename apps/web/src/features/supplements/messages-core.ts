import type { Catalog } from "../../i18n/catalog";

/** The texts the first visit needs (Today and the shell); the rest of this feature's texts load with its screens (see `messages.ts`). */
export const SUPPLEMENT_CORE_IT = {
  "sup.title": "Integratori",
  "sup.row.pending": "Integratori: {count} da prendere",
  "sup.row.pending.one": "Integratori: 1 da prendere",
  "sup.row.done": "Integratori: tutti presi oggi",
  "sup.row.none": "Aggiungi i tuoi integratori",
} as const;

export type SupplementCoreKey = keyof typeof SUPPLEMENT_CORE_IT;

export const SUPPLEMENT_CORE_EN: Record<SupplementCoreKey, string> = {
  "sup.title": "Supplements",
  "sup.row.pending": "Supplements: {count} to take",
  "sup.row.pending.one": "Supplements: 1 to take",
  "sup.row.done": "Supplements: all taken today",
  "sup.row.none": "Add your supplements",
};

export const SUPPLEMENT_CORE: Catalog<SupplementCoreKey> = { it: SUPPLEMENT_CORE_IT, en: SUPPLEMENT_CORE_EN };
