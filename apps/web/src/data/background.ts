import { AFTER_FIRST_SCREEN_MS, startLater } from "../startup-delay";
import type { AppRuntime } from "./types";

/**
 * What keeps running while the app is open, whatever screen is shown. It loads after the first paint and each part is its own chunk.
 * The host of an AI service nobody set a key for is closed at once (a safety, and a file of two kilobytes). The rest waits for the first
 * screen: intervals.icu is read when the app opens and every 30 minutes (only if the person connected it), the photos follow the records
 * to the other devices, and the reminders the person turned on ring at their time.
 */
export function startBackground(runtime: AppRuntime): void {
  void startLater(() => import("../security/ai-host"), (guard) => guard.guardAiHosts(runtime));
  setTimeout(() => {
    void startLater(() => import("../sync/poll"), (poll) => poll.startSyncPolling(runtime));
    void startLater(() => import("../features/icu/autosync"), (icu) => icu.startIcuAutoSync(runtime));
    void startLater(() => import("../features/foods/photo/autosync"), (photos) => photos.startPhotoSync(runtime));
    void startLater(() => import("../features/nutrition/reminders/runner"), (reminders) => reminders.startReminders(runtime));
    void startLater(() => import("../features/workout/effort-reminder"), (effort) => effort.startEffortReminder(runtime));
  }, AFTER_FIRST_SCREEN_MS);
}
