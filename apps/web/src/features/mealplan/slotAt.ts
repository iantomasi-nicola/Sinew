/** The meal a person is most likely logging at this hour of the day (a starting choice, changed with one tap in the sheet). */
export function slotAt(hour: number): string {
  return hour < 4 ? "snack" : hour < 11 ? "breakfast" : hour < 15 ? "lunch" : hour < 18 ? "snack" : "dinner";
}
