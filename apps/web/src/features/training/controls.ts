import type { DataContext } from "@sinew/data";
import type { IsoDate, PlannedWorkout } from "@sinew/domain";
import type { TrainingFormat } from "./format";
import type { Action, Edit } from "./training";
import type { Place } from "./url";

/** Everything a sheet of the week needs, handed down once so no sheet reads the store or the URL on its own. */
export interface Controls {
  readonly format: TrainingFormat;
  readonly plan: readonly PlannedWorkout[];
  readonly place: Place;
  readonly today: IsoDate;
  /** The link to a place (the current one with the changes given), always a real URL. */
  readonly href: (change: Partial<Place>) => string;
  /** Applies an edit to the plan, records one undoable step and says so. Resolves to whether it worked. */
  readonly perform: (action: Action, edit: Edit, done: string) => Promise<boolean>;
  readonly newId: () => string;
  /** Leaves the open sheet (a link target for «Chiudi»). */
  readonly closeHref: string;
  /** What went wrong in the last action, to say it inside the open sheet (the snackbar sits behind a modal sheet). */
  readonly error: string | null;
  readonly ctx: DataContext;
  /** Says something short (an error, a confirmation) without an undo. */
  readonly say: (text: string, error?: boolean) => void;
}
