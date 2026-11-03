import type { IntensityTarget, Phase, StrengthLoad } from "@sinew/domain";
import { fill, type WorkoutKey } from "./messages";
import { formatClock } from "./model";

/** The words of a phase, in the language of the screen. Pure: the caller passes the catalog function and the number format. */
export interface Words {
  readonly t: (key: WorkoutKey) => string;
  readonly number: (value: number) => string;
}

export function loadText(load: StrengthLoad, w: Words): string {
  if ("kg" in load) return fill(w.t("load.kg"), { kg: w.number(load.kg) });
  if ("percentOf1RM" in load) return fill(w.t("load.percent"), { value: w.number(load.percentOf1RM) });
  return w.t("load.bodyweight");
}

export function targetText(target: IntensityTarget, w: Words): string {
  if ("zone" in target) return fill(w.t("target.zone"), { zone: target.zone });
  if ("rpe" in target) return fill(w.t("target.rpe"), { rpe: w.number(target.rpe) });
  const key = target.of === "pace" ? "target.pace" : target.of === "ftp" ? "target.ftp" : "target.hr";
  return fill(w.t(key), { percent: w.number(target.percent) });
}

export function distanceText(meters: number, w: Words): string {
  return meters >= 1000 && meters % 100 === 0 ? fill(w.t("phase.distance.km"), { value: w.number(meters / 1000) }) : fill(w.t("phase.distance.m"), { value: w.number(meters) });
}

const isRestMinute = (phase: Phase): boolean => phase.restMinute === true;

/** What the phase is called: the exercise or label of the script, otherwise its kind. */
export function phaseName(phase: Phase, w: Words): string {
  if (phase.label !== undefined && phase.label !== "") return phase.label;
  if (isRestMinute(phase)) return w.t("phase.restMinute");
  switch (phase.kind) {
    case "interval":
      return w.t("phase.interval");
    case "set":
      return w.t("phase.set");
    case "hold":
      return w.t("phase.hold");
    case "rest":
      return w.t("phase.rest");
    case "emom-round":
      return w.t("phase.emom");
    case "amrap":
      return w.t("phase.amrap");
  }
}

/** Where the phase stands in its block: «Serie 2 di 3», «Minuto 4 di 12», «Giro 3 di 5». */
export function phasePosition(phase: Phase, w: Words): string {
  const n = phase.setNumber ?? 1;
  const of = phase.setCount ?? 1;
  let text: string;
  switch (phase.kind) {
    case "set":
      text = fill(w.t("phase.setOf"), { n, of });
      break;
    case "hold":
      text = fill(w.t("phase.holdOf"), { n, of });
      break;
    case "emom-round":
      text = fill(w.t("phase.minuteOf"), { n, of });
      break;
    case "amrap":
      return w.t("phase.amrap");
    case "rest":
      return w.t("phase.rest");
    case "interval":
      return phase.round !== undefined ? fill(w.t("phase.roundOf"), { n: phase.round.index, of: phase.round.of }) : w.t("phase.interval");
  }
  return phase.round !== undefined ? fill(w.t("phase.withRound"), { what: text, n: phase.round.index, of: phase.round.of }) : text;
}

/**
 * The plan of the phase in a short line («8 × 10 kg», «Z2 · 5 km», «3 ripetizioni»); null when the script said nothing more.
 * `omitTime` leaves out the length and the distance: the live screen already shows them as its big figure, and a number is said once.
 */
export function phaseDetail(phase: Phase, w: Words, omitTime = false): string | null {
  const parts: string[] = [];
  if (phase.kind === "rest") return phase.durationSeconds === undefined || omitTime ? null : formatClock(phase.durationSeconds, "up");
  if (phase.kind === "amrap") {
    const items = (phase.items ?? []).map((item) => (item.reps !== undefined ? `${String(item.reps)} ${item.label}` : item.label)).filter((x) => x !== "");
    if (phase.durationSeconds !== undefined && !omitTime) parts.push(fill(w.t("phase.amrapMinutes"), { time: formatClock(phase.durationSeconds, "up") }));
    if (items.length > 0) parts.push(fill(w.t("phase.amrapItems"), { items: items.join(", ") }));
    return parts.join(" · ");
  }
  if (phase.reps !== undefined) {
    parts.push(phase.load !== undefined ? fill(w.t("phase.repsLoad"), { reps: phase.reps, load: loadText(phase.load, w) }) : fill(w.t("phase.reps"), { reps: phase.reps }));
  } else if (phase.load !== undefined) {
    parts.push(loadText(phase.load, w));
  }
  if (phase.target !== undefined) parts.push(targetText(phase.target, w));
  if (phase.ramp !== undefined) parts.push(fill(w.t("target.ramp"), { from: w.number(phase.ramp.from), to: w.number(phase.ramp.to) }));
  if (!omitTime) {
    if (phase.distanceMeters !== undefined) parts.push(distanceText(phase.distanceMeters, w));
    else if (phase.durationSeconds !== undefined && phase.kind !== "emom-round") parts.push(formatClock(phase.durationSeconds, "up"));
  }
  return parts.length === 0 ? null : parts.join(" · ");
}

/** One line for «what comes next»: the name and, when there is one, the plan. */
export function phaseSummary(phase: Phase, w: Words): string {
  const detail = phaseDetail(phase, w);
  const name = phaseName(phase, w);
  return detail === null || (phase.kind === "rest" && detail === name) ? name : `${name} · ${detail}`;
}
