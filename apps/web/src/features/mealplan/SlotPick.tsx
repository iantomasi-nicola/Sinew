import { SegmentedControl } from "@sinew/ui";
import type { MealFormat } from "./format";
import type { MealPlanKey } from "./messages";

/** Which meal of the day: the meals the plan already has, plus the one chosen. Equal columns, no dropdown. */
export function SlotPick({ format, label, slots, value, onChange }: { readonly format: MealFormat<MealPlanKey>; readonly label: string; readonly slots: readonly string[]; readonly value: string; readonly onChange: (slot: string) => void }) {
  const all = slots.includes(value) ? slots : [...slots, value];
  return <SegmentedControl layout="fill" label={label} value={value} options={all.map((slot) => ({ value: slot, label: format.slot(slot) }))} onChange={onChange} />;
}
