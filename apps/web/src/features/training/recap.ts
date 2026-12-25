import { dismissedKeys, workoutRecapModel, type Activity, type IsoDate, type RecapSection, type Result, type RecapError, type WorkoutRecapModel, type WorkoutSession } from "@sinew/domain";
import { todayOf } from "../pantry/kitchen";
import type { LogState } from "./useTraining";

export type RecapSubject = Readonly<{
  session: WorkoutSession | undefined;
  activity: Activity | undefined;
  day: IsoDate | undefined;
  recap: Result<WorkoutRecapModel, RecapError>;
}>;

/** What was done (a live session or an activity) and its recap for the chosen sections: ONE builder for the detail page and the story. */
export function recapFor(state: Extract<LogState, { status: "ready" }>, kind: "session" | "activity", id: string, include: readonly RecapSection[], locale: "it" | "en"): RecapSubject | null {
  const session = kind === "session" ? state.sessions.find((s) => s.id === id) : undefined;
  const activity = kind === "activity" ? state.activities.find((a) => a.id === id) : undefined;
  if (session === undefined && activity === undefined) return null;
  const day = activity?.day ?? (session === undefined ? undefined : todayOf(session.startedAtMs));
  const recap = workoutRecapModel(
    { ...(session === undefined ? {} : { session }), ...(activity === undefined ? {} : { activity }) },
    { decimals: 1, decimalSeparator: locale === "it" ? "," : ".", include, ...(day === undefined ? {} : { day }), records: state.records, dismissed: dismissedKeys(state.dismissed) },
  );
  return { session, activity, day, recap };
}
