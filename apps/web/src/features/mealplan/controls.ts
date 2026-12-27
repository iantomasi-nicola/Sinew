import { type FillPreferencesLookup, type FoodMark, type NutritionLimits } from "@sinew/data";
import type { DataContext } from "@sinew/data";
import type { IsoDate, MealLogEntry, PlanItem, PlanRef, RecurringMeal, RecurringProposal, Result, TemplateError, WeekTemplate } from "@sinew/domain";
import type { OtherMeal } from "./actions";
import type { Clip, DayClip, MealPlace } from "./clipboard";
import type { MealFormat } from "./format";
import type { MealPlanKey } from "./messages";
import type { Action, Data, Line } from "./mealplan";
import type { Place } from "./url";
import type { Recurring } from "./useRecurring";
import type { Templates } from "./useTemplates";

/** Everything a view or a sheet of the Meal Plan needs, handed down once so no screen reads the store or the URL on its own. */
export interface Controls {
  readonly format: MealFormat<MealPlanKey>;
  readonly data: Data;
  readonly targets: NutritionLimits;
  /** Whether the person has saved limits (an empty set of limits is not «set»). */
  readonly limitsSet: boolean;
  /** The share of the day (percent) the person chose for some meals, and what the store says about the record. */
  readonly fillPreferences: FillPreferencesLookup;
  readonly place: Place;
  readonly today: IsoDate;
  /** The link to a place (the current one with the changes given), always a real URL. */
  readonly href: (change: Partial<Place>) => string;
  /** Applies an edit to the plan, records one undoable step and says so. Resolves to whether it worked. */
  readonly perform: (action: Action, edit: (items: readonly PlanItem[]) => Result<readonly PlanItem[], TemplateError>, done: string) => Promise<boolean>;
  /** The meal copied last, if any (one at a time). */
  readonly clip: Clip | null;
  readonly copyMeal: (place: MealPlace) => void;
  readonly pasteMeal: (place: MealPlace) => Promise<void>;
  /** The day copied last, if any (one at a time, apart from the meal). */
  readonly dayClip: DayClip | null;
  readonly copyDay: (day: IsoDate) => void;
  readonly pasteDay: (day: IsoDate) => Promise<void>;
  /** Takes one entry away with a gesture or a key: one undoable step; an eaten or locked entry stays and the screen says why. Resolves to whether it was removed. */
  readonly removeLine: (line: Line) => Promise<boolean>;
  /** Empties a meal / a day in one undoable step; what is eaten or locked stays and is counted in the message. Resolves to whether anything was removed. */
  readonly clearMeal: (place: MealPlace) => Promise<boolean>;
  readonly clearDay: (day: IsoDate) => Promise<boolean>;
  readonly toggleEaten: (line: Line) => Promise<void>;
  /** Skips a planned entry (a meal not going to be eaten) or puts it back on the plan: one undoable step. An eaten entry is not skipped and the screen says why. Resolves to whether it changed. */
  readonly skipLine: (line: Line, skipped: boolean) => Promise<boolean>;
  /** Marks a plan item eaten with the quantity really eaten (`eaten`), one atomic write; says so with an undo. Resolves to whether it worked. */
  readonly eatAs: (line: Line, eaten: PlanRef) => Promise<boolean>;
  /** Changes the quantity of an item already eaten (it stays ticked), one atomic write; says so with an undo. Resolves to whether it worked. */
  readonly correctEaten: (line: Line, eaten: PlanRef) => Promise<boolean>;
  /** Records something eaten off the plan, one atomic write; says so with an undo. Resolves to whether it worked. */
  readonly logOther: (input: { readonly day: IsoDate; readonly slot: string; readonly meal: OtherMeal }) => Promise<boolean>;
  /** Records several things eaten off the plan in one meal («as yesterday»), one atomic write; says so with an undo that takes all of them back. Resolves to whether it worked. */
  readonly logOthers: (input: { readonly day: IsoDate; readonly slot: string; readonly meals: readonly OtherMeal[] }) => Promise<boolean>;
  /** Takes back a thing eaten off the plan. */
  readonly takeBack: (entry: MealLogEntry) => Promise<void>;
  /** The saved weeks. */
  readonly templates: Templates;
  /** Deletes a saved week and says so with an «Annulla» that puts it back. */
  readonly deleteTemplate: (template: WeekTemplate) => Promise<void>;
  /** Back to the plan's and the default shares of the day; a choice that is given up comes back with «Annulla» (`undoable`). Resolves to what happened, `false` if it failed. */
  readonly resetShares: () => Promise<"undoable" | "plain" | false>;
  /** Replaces a saved week with `next` (same id) and says so with an «Annulla» that puts the previous entries back. Resolves to whether it worked. */
  readonly updateTemplate: (previous: WeekTemplate, next: WeekTemplate) => Promise<boolean>;
  /** The recurring meals: rules that only PROPOSE, never write the plan by themselves. */
  readonly recurring: Recurring;
  /** Saves a recurring meal (new or changed) and says `done`. Resolves to whether it worked. */
  readonly saveRecurring: (rule: RecurringMeal, done: string) => Promise<boolean>;
  readonly deleteRecurring: (rule: RecurringMeal) => Promise<boolean>;
  /** The person confirmed these proposals: their meals go into the plan in ONE undoable step. Resolves to whether it worked. */
  readonly acceptRecurring: (proposals: readonly RecurringProposal[]) => Promise<boolean>;
  /** «Not this time»: the rule is not proposed again for that day. */
  readonly skipRecurring: (proposal: RecurringProposal) => Promise<void>;
  /** Marks a food or recipe as favourite or excluded, or takes the mark away (`null`). A toggle that is its own undo: the mark is shown where it is set. Resolves to whether it worked. */
  readonly mark: (kind: FoodMark["kind"], id: string, mark: FoodMark["mark"] | null) => Promise<boolean>;
  /** Prefers or ignores what is in the pantry when filling (a toggle that is its own undo). Resolves to whether it worked. */
  readonly setIgnorePantry: (ignore: boolean) => Promise<boolean>;
  readonly newId: () => string;
  /** Leaves the open sheet (a link target for «Chiudi»). */
  readonly closeHref: string;
  /** Says something short (an error, a confirmation) without an undo. */
  /** The store, for the few writes that are not plan edits (the limits). */
  readonly ctx: DataContext;
  readonly say: (text: string, error?: boolean) => void;
}
