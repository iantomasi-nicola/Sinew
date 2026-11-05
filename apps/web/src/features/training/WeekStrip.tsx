import { addDays, isIsoDate, type IsoDate } from "@sinew/domain";
import { DayStrip } from "@sinew/ui";
import { useState } from "react";
import { mondayOf } from "../mealplan/mealplan";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";

export interface WeekStripProps {
  readonly controls: Controls;
  readonly label: string;
  /** The week the strip opens on (the week of the item the sheet is about). */
  readonly anchor: IsoDate;
  readonly value: IsoDate | null;
  readonly onChange: (day: IsoDate) => void;
  /** The day the item is on now: it is shown but cannot be chosen as the destination. */
  readonly origin?: IsoDate;
}

/** The days of a week to choose the destination from, one week at a time: any day is reachable without a calendar widget. */
export function WeekStrip({ controls, label, anchor, value, onChange, origin }: WeekStripProps) {
  const { format } = controls;
  const { t, fmt } = format;
  const [monday, setMonday] = useState(() => mondayOf(anchor));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => ({
    value: day,
    label: format.dayLabel(day),
    weekday: format.weekday(day),
    day: format.dayNumber(day),
    ...(day === origin ? { disabled: true, note: t("sheet.here") } : {}),
  }));
  return (
    <DayStrip
      label={label}
      days={days}
      value={value}
      onChange={(day) => {
        if (isIsoDate(day)) onChange(day);
      }}
      range={fill(t("weekOf"), { from: fmt.day(monday), to: fmt.day(addDays(monday, 6)) })}
      previousLabel={t("prev")}
      nextLabel={t("next")}
      onPage={(step) => setMonday((current) => addDays(current, step * 7))}
    />
  );
}
