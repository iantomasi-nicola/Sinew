import { type NutritionLimits } from "@sinew/data";
import type { DataContext } from "@sinew/data";
import type { IsoDate, MealLogEntry, PlanError, PlanItem, PlanRef, Result } from "@sinew/domain";
import type { OtherMeal } from "./actions";
import type { Clip, MealPlace } from "./clipboard";
import type { MealFormat } from "./format";
import type { Action, Data, Line } from "./mealplan";
import type { Place } from "./url";

/** Everything a view or a sheet of the Meal Plan needs, handed down once so no screen reads the store or the URL on its own. */
export interface Controls {
  readonly format: MealFormat;
  readonly data: Data;
  readonly targets: NutritionLimits;
  /** Whether the person has saved limits (an empty set of limits is not «set»). */
  readonly limitsSet: boolean;
  readonly place: Place;
  readonly today: IsoDate;
  /** The link to a place (the current one with the changes given), always a real URL. */
  readonly href: (change: Partial<Place>) => string;
  /** Applies an edit to the plan, records one undoable step and says so. Resolves to whether it worked. */
  readonly perform: (action: Action, edit: (items: readonly PlanItem[]) => Result<readonly PlanItem[], PlanError>, done: string) => Promise<boolean>;
  /** The meal copied last, if any (one at a time). */
  readonly clip: Clip | null;
  readonly copyMeal: (place: MealPlace) => void;
  readonly pasteMeal: (place: MealPlace) => Promise<void>;
  readonly toggleEaten: (line: Line) => Promise<void>;
  /** Marks a plan item eaten with the quantity really eaten (`eaten`), one atomic write; says so with an undo. Resolves to whether it worked. */
  readonly eatAs: (line: Line, eaten: PlanRef) => Promise<boolean>;
  /** Records something eaten off the plan, one atomic write; says so with an undo. Resolves to whether it worked. */
  readonly logOther: (input: { readonly day: IsoDate; readonly slot: string; readonly meal: OtherMeal }) => Promise<boolean>;
  /** Takes back a thing eaten off the plan. */
  readonly takeBack: (entry: MealLogEntry) => Promise<void>;
  readonly newId: () => string;
  /** Leaves the open sheet (a link target for «Chiudi»). */
  readonly closeHref: string;
  /** Says something short (an error, a confirmation) without an undo. */
  /** The store, for the few writes that are not plan edits (the limits). */
  readonly ctx: DataContext;
  readonly say: (text: string, error?: boolean) => void;
}
