/** Where a physiological number comes from. Shown on every such quantity. */
export const PROVENANCE = ["measured", "derived", "estimated"] as const;
export type Provenance = (typeof PROVENANCE)[number];

export function isProvenance(value: unknown): value is Provenance {
  return typeof value === "string" && (PROVENANCE as readonly string[]).includes(value);
}
