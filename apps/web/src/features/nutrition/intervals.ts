import type { Range } from "@sinew/science";
import type { Format } from "../pantry/format";

/** «180–270 g»: an interval as the source gives it; one number when the two ends are the same. */
export function rangeText(format: Format, r: Range<string>, digits = 0): string {
  const low = format.number(r.low, digits);
  const high = format.number(r.high, digits);
  return low === high ? `${low} ${r.unit}` : `${low}–${high} ${r.unit}`;
}
