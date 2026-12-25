import type { AppRuntime } from "./types";

/**
 * What keeps running while the app is open, whatever screen is shown. It loads after the first paint and each part is its own chunk:
 * intervals.icu is read when the app opens and every 30 minutes (only if the person connected it), the photos follow the records to the
 * other devices, the reminders the person turned on ring at their time, and the host of an AI service nobody set a key for is closed.
 */
export function startBackground(runtime: AppRuntime): void {
  void import("../security/ai-host").then((guard) => guard.guardAiHosts(runtime));
  void import("../features/icu/autosync").then((icu) => icu.startIcuAutoSync(runtime));
  void import("../features/foods/photo/autosync").then((photos) => photos.startPhotoSync(runtime));
  void import("../features/nutrition/reminders/runner").then((reminders) => reminders.startReminders(runtime));
}
