import type { RecapSection, WorkoutRecapModel } from "@sinew/domain";

/*
  What the story shows, as plain text, from the recap model alone (whatever is not in the model is not on the picture). Pure: no canvas, no
  colours, no fonts. A section the person did not tick is not in the model at all (`workoutRecapModel` only keeps what `include` lists), a
  ticked one without data is left out, never drawn empty. Every word comes from the caller's labels.
*/

/** The sections that can be on the story, in the order they are listed. Heart rate and elevation start unticked: they are the most personal. */
export const STORY_SECTIONS: readonly RecapSection[] = ["title", "date", "duration", "sets", "volume", "distance", "pace", "heartRate", "elevation", "records"];
export const STORY_DEFAULT: readonly RecapSection[] = ["title", "date", "duration", "sets", "volume", "distance", "pace", "records"];

export type StoryLabels = Readonly<{
  duration: string;
  sets: string;
  volume: string;
  distance: string;
  pace: string;
  heartRate: string;
  elevation: string;
  records: string;
  kg: string;
  km: string;
  pacePerKm: string;
  bpm: string;
  meters: string;
}>;

export type StoryFigure = Readonly<{ label: string; value: string; unit?: string }>;
export type StoryContent = Readonly<{
  title: string | null;
  /** The date already written for the person's language. */
  date: string | null;
  figures: readonly StoryFigure[];
  records: readonly Readonly<{ subject: string; value: string }>[];
  recordsLabel: string;
}>;

export function storyContent(model: WorkoutRecapModel, labels: StoryLabels, dateText: string | null): StoryContent {
  const figures: StoryFigure[] = [];
  if (model.duration !== undefined) figures.push({ label: labels.duration, value: model.duration.totalText });
  if (model.sets !== undefined) figures.push({ label: labels.sets, value: `${String(model.sets.done)}/${String(model.sets.total)}` });
  if (model.volume !== undefined) figures.push({ label: labels.volume, value: model.volume.text, unit: labels.kg });
  if (model.distance !== undefined) figures.push({ label: labels.distance, value: model.distance.kmText, unit: labels.km });
  if (model.pace !== undefined) figures.push({ label: labels.pace, value: model.pace.text, unit: labels.pacePerKm });
  if (model.heartRate !== undefined) figures.push({ label: labels.heartRate, value: model.heartRate.text, unit: labels.bpm });
  if (model.elevation !== undefined) figures.push({ label: labels.elevation, value: model.elevation.text, unit: labels.meters });
  return {
    title: model.title ?? null,
    date: model.day === undefined ? null : dateText,
    figures,
    records: (model.records ?? []).map((r) => ({ subject: r.subject, value: r.text })),
    recordsLabel: labels.records,
  };
}
