import { addDays, isIsoDate, type IsoDate } from "@sinew/domain";
import { DayStrip } from "@sinew/ui";
import { useState } from "react";
import { fill } from "../pantry/format";
import type { MealFormat } from "./format";
import { mondayOf } from "./mealplan";

export interface DayPickProps {
  readonly format: MealFormat;
  readonly label: string;
  /** The week the strip opens on (the week of the day the sheet is about). */
  readonly anchor: IsoDate;
  readonly value: IsoDate | null;
  readonly onChange: (day: IsoDate) => void;
  /** The day the item is on now: shown, but it cannot be chosen as the destination. */
  readonly origin?: IsoDate;
}

/** The days of a week to choose from, one week at a time: any day is reachable without a calendar widget or a native date field. */
export function DayPick({ format, label, anchor, value, onChange, origin }: DayPickProps) {
  const { t, fmt } = format;
  const [monday, setMonday] = useState(() => mondayOf(anchor));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => ({
    value: day,
    label: format.dayLabel(day),
    weekday: format.weekday(day),
    day: format.dayNumber(day),
    ...(day === origin ? { disabled: true, note: t("dp.here") } : {}),
  }));
  return (
    <DayStrip
      label={label}
      days={days}
      value={value}
      onChange={(day) => {
        if (isIsoDate(day)) onChange(day);
      }}
      range={fill(t("dp.range"), { from: fmt.day(monday), to: fmt.day(addDays(monday, 6)) })}
      previousLabel={t("dp.prev")}
      nextLabel={t("dp.next")}
      onPage={(step) => setMonday((current) => addDays(current, step * 7))}
    />
  );
}
