import { normalizeBarcode, type BarcodeError } from "@sinew/domain";

/** What the person typed in the search box: nothing, a barcode (checked), a barcode that cannot be right, or a name. */
export type OffQuery =
  | { readonly kind: "empty" }
  | { readonly kind: "name"; readonly text: string }
  | { readonly kind: "barcode"; readonly code: string }
  | { readonly kind: "bad-barcode"; readonly reason: BarcodeError };

/** Eight digits or more (spaces and hyphens allowed) is a barcode; a mistyped one is refused, never searched as a name. */
export function classifyOffQuery(raw: string): OffQuery {
  const text = raw.trim();
  if (text === "") return { kind: "empty" };
  if (/^[\d\s-]+$/.test(text) && text.replace(/[\s-]/g, "").length >= 8) {
    const normal = normalizeBarcode(text);
    return normal.ok ? { kind: "barcode", code: normal.value } : { kind: "bad-barcode", reason: normal.error };
  }
  return { kind: "name", text };
}
