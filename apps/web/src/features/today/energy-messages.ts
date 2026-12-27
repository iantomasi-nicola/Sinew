import type { Catalog } from "../../i18n/catalog";

/** The texts of the energy tile of Today: they load with its own chunk. */
const it = {
  "en.title": "Fabbisogno",
  "en.open": "Energia",
  "en.balance": "Finora oggi: {value} kcal rispetto al fabbisogno. La giornata non è finita.",
} as const;

export type EnergyTileKey = keyof typeof it;

const en: Record<EnergyTileKey, string> = {
  "en.title": "Daily need",
  "en.open": "Energy",
  "en.balance": "So far today: {value} kcal against the need. The day is not over.",
};

export const ENERGY_TILE_MESSAGES: Catalog<EnergyTileKey> = { it, en };
