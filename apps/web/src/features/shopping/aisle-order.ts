import { AISLES, type Aisle } from "@sinew/domain";
import { z } from "zod";
import { useState } from "react";

/*
  THE order of the aisles, one for the whole shopping area: the list and the supermarket mode both read it, the person changes it in one place.
  Kept on this device only (like the view of the pantry): it is how one walks one's own shop, not data of the person. Foods without an aisle
  always come last, so the order is only about the ten aisles.
*/

const KEY = "sinew.shopping.aisleOrder";

const isAisle = (value: unknown): value is Aisle => typeof value === "string" && (AISLES as readonly string[]).includes(value);

/** Any list of names as a full order: unknown names and repeats dropped, missing aisles put back at the end in their usual order. */
export function normalizeOrder(names: readonly unknown[]): readonly Aisle[] {
  const seen = new Set<Aisle>();
  for (const name of names) if (isAisle(name)) seen.add(name);
  return [...seen, ...AISLES.filter((a) => !seen.has(a))];
}

/** One aisle one place earlier (`-1`) or later (`1`); at an end nothing changes. */
export function moveAisle(order: readonly Aisle[], aisle: Aisle, by: -1 | 1): readonly Aisle[] {
  const from = order.indexOf(aisle);
  const to = from + by;
  if (from < 0 || to < 0 || to >= order.length) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, aisle);
  return next;
}

export function loadAisleOrder(): readonly Aisle[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return AISLES;
    const parsed = z.array(z.unknown()).safeParse(JSON.parse(raw));
    return parsed.success ? normalizeOrder(parsed.data) : AISLES;
  } catch {
    return AISLES;
  }
}

export function saveAisleOrder(order: readonly Aisle[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(order));
  } catch {
    // Not kept: the screens still work, they start from the usual order after a reload.
  }
}

/** The order for a screen, and the way to change it (kept at once, shown at once). */
export function useAisleOrder(): readonly [readonly Aisle[], (next: readonly Aisle[]) => void] {
  const [order, setOrder] = useState<readonly Aisle[]>(loadAisleOrder);
  return [
    order,
    (next) => {
      saveAisleOrder(next);
      setOrder(next);
    },
  ];
}
