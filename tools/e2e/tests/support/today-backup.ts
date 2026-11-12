import type { Json } from "@sinew/data";
import { dayAt, kitchenBackup, record } from "./kitchen-backup";

/*
  The kitchen week of support/kitchen-backup.ts plus what Today also reads, as plain JSON worked out by hand. Every id, name and value is invented.

    weight   two days ago 81 kg, yesterday 80 kg, nothing today -> latest 80 kg (yesterday), mean of the two 80,5 kg
    workout  today 18:00 «Lungo di prova», declared duration 1800 s -> 30 min
*/

export const TODAY_WORKOUT = "00000000-0000-4000-8000-0000000000a0";
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

const weighIn = (n: number, offset: number, weightKg: number): Json => record("weigh_ins", uuid(n), { id: uuid(n), day: dayAt(offset), weightKg, source: "manual" });

export function todayBackup(options: { readonly withWeight?: boolean; readonly extra?: readonly Json[] } = {}): Buffer {
  const extra: Json[] = [
    record("planned_workouts", TODAY_WORKOUT, {
      id: TODAY_WORKOUT,
      day: dayAt(0),
      startTime: "18:00",
      title: "Lungo di prova",
      sport: "running",
      script: "10m Z1\n3x (3m Z4, 2m Z1)\n5m Z1\n",
      durationSeconds: 1800,
      source: "local",
      sync: "local-only",
    }),
  ];
  if (options.withWeight ?? true) extra.push(weighIn(101, -2, 81), weighIn(102, -1, 80));
  return kitchenBackup({ extra: [...extra, ...(options.extra ?? [])] });
}
