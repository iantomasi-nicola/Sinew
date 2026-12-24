/**
 * The Sinew mark: one S drawn as a single stroke on a 64 unit grid. Two tangent semicircles of radius 10 (centres (32,22) and (32,42))
 * end in straight tails of 14 units, like a tendon anchoring to the bone. Stroke 6, round caps and joins. The only source of the
 * geometry: the interface component and the icon generator (`tools/brand`) both read it, so the two can never drift apart.
 */
export const MARK_PATH = "M46 12H32A10 10 0 0 0 32 32A10 10 0 0 1 32 52H18";
export const MARK_STROKE = 6;
export const MARK_GRID = 64;
/** The farthest the drawn mark reaches from the grid centre (the end of a tail plus half the stroke), used to keep it inside a safe zone. */
export const MARK_REACH = Math.hypot(14, 20) + MARK_STROKE / 2;
