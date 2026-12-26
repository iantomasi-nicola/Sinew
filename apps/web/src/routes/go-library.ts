import { foodFromData, recipeFromData } from "@sinew/data";
import { useEffect, useState } from "react";
import { useAppData } from "../data/AppData";

/** A food or a recipe, as the search needs it: its name and where it opens. */
export interface Item {
  readonly id: string;
  readonly name: string;
  readonly brand: string | null;
}

export interface Library {
  readonly foods: readonly Item[];
  readonly recipes: readonly Item[];
}

const EMPTY: Library = { foods: [], recipes: [] };

/**
 * The foods and recipes, once the data is open (before that the search finds screens and actions only: it never waits).
 * Read once when the screen opens: it lives for the seconds of one search. What cannot be read is left out.
 */
export function useLibrary(): Library {
  const state = useAppData();
  const runtime = state.phase === "ready" ? state.runtime : null;
  const [library, setLibrary] = useState<Library>(EMPTY);
  useEffect(() => {
    if (runtime === null) return;
    let current = true;
    void Promise.all([runtime.data.store.list("foods"), runtime.data.store.list("recipes")]).then(([foods, recipes]) => {
      if (!current) return;
      setLibrary({
        foods: foods.flatMap((r) => {
          const made = foodFromData(r.data);
          return made.ok ? [{ id: made.value.id, name: made.value.name, brand: made.value.brand ?? null }] : [];
        }),
        recipes: recipes.flatMap((r) => {
          const made = recipeFromData(r.data);
          return made.ok ? [{ id: made.value.id, name: made.value.name, brand: null }] : [];
        }),
      });
    }, () => undefined);
    return () => {
      current = false;
    };
  }, [runtime]);
  return library;
}
