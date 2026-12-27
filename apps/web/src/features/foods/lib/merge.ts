import type { Json, RecordKey, StoredRecord } from "@sinew/data";

/*
  Merging two foods that are the same thing twice (SNW-337). Never automatic: the person chooses which one stays and sees the
  preview first. Everything that pointed at the duplicate (the plan, the log, the stock movements, the recipes, the templates)
  now points at the food that stays, and the duplicate is deleted: ONE write, with the way back kept next to it.
  A pure function of the records: it reads them and says what to write; it writes nothing.
*/

/** One record to put back as it was (`data`), or, with `null`, to delete again because the merge created it. */
export interface UndoEntry {
  readonly collection: string;
  readonly id: string;
  readonly data: Json | null;
}

export interface MergePlan {
  readonly puts: readonly { readonly key: RecordKey; readonly data: Json }[];
  readonly removes: readonly RecordKey[];
  /** How many records of each collection now point at the food that stays. */
  readonly moved: Readonly<Record<string, number>>;
  readonly undo: readonly UndoEntry[];
}

/** Collections that hold ONE record per food: a second one for the same food would be a copy. */
const ONE_PER_FOOD = ["food_prices", "food_micros"] as const;

/** `data` with every `foodId` that is `from` replaced by `to`; `null` when nothing changed. */
function retarget(data: Json, from: string, to: string): Json | null {
  let changed = false;
  const walk = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === "object") {
      const out: { [key: string]: Json } = {};
      for (const [key, inner] of Object.entries(value)) {
        if (key === "foodId" && inner === from) {
          out[key] = to;
          changed = true;
        } else out[key] = walk(inner as Json);
      }
      return out;
    }
    return value;
  };
  const result = walk(data);
  return changed ? result : null;
}

const foodIdOf = (data: Json | null): string | null => {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  const id = (data as { foodId?: unknown }).foodId;
  return typeof id === "string" ? id : null;
};

/** What merging `drop` into `keep` writes. Deleted records are not read; merging a food into itself writes nothing. */
export function planMerge(records: readonly StoredRecord[], keep: string, drop: string): MergePlan {
  const puts: { key: RecordKey; data: Json }[] = [];
  const removes: RecordKey[] = [];
  const undo: UndoEntry[] = [];
  const moved: Record<string, number> = {};
  if (keep === drop) return { puts, removes, moved, undo };
  const live = records.filter((r) => !r.deleted && r.data !== null);
  const has = (collection: string, test: (r: StoredRecord) => boolean): boolean => live.some((r) => r.collection === collection && test(r));

  for (const record of live) {
    const { collection, id } = record;
    const data = record.data as Json;
    if (collection === "foods") {
      if (id === drop) {
        removes.push({ collection, id });
        undo.push({ collection, id, data });
      }
      continue;
    }
    if (collection === "food_marks") {
      if (id !== drop) continue;
      if (!has(collection, (r) => r.id === keep)) {
        puts.push({ key: { collection, id: keep }, data });
        undo.push({ collection, id: keep, data: null });
      }
      removes.push({ collection, id });
      undo.push({ collection, id, data });
      continue;
    }
    const pointed = retarget(data, drop, keep);
    if (pointed === null) continue;
    if ((ONE_PER_FOOD as readonly string[]).includes(collection) && has(collection, (r) => foodIdOf(r.data) === keep)) {
      removes.push({ collection, id });
    } else {
      puts.push({ key: { collection, id }, data: pointed });
      moved[collection] = (moved[collection] ?? 0) + 1;
    }
    undo.push({ collection, id, data });
  }
  return { puts, removes, moved, undo };
}
