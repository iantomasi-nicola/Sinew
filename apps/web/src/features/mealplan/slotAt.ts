/** The meal a person is most likely logging at this hour of the day (a starting choice, changed with one tap in the sheet). */
export function slotAt(hour: number): string {
  return hour < 4 ? "snack" : hour < 11 ? "breakfast" : hour < 15 ? "lunch" : hour < 18 ? "snack" : "dinner";
}

/**
 * The meals an hour of the day touches: those of the clock times from `margin` minutes before to `margin` minutes after
 * (`minutes` since midnight, the day wraps). The log keeps the meal and not the minute, so «around that hour» can only be said in meals.
 */
export function slotsNear(minutes: number, margin = 90): readonly string[] {
  const found: string[] = [];
  for (let at = minutes - margin; at <= minutes + margin; at += 30) {
    const slot = slotAt(Math.floor((((at % 1440) + 1440) % 1440) / 60));
    if (!found.includes(slot)) found.push(slot);
  }
  return found;
}
