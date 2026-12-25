/**
 * How long what the first screen does not need waits after the page has loaded (service worker, sync, reminders, the message for a screen
 * that cannot be downloaded). The first screen is drawn in that time: these files and their start-up work would otherwise compete with it for
 * the connection and the thread, and about a fifth of what loads before the first content was them.
 */
export const AFTER_FIRST_SCREEN_MS = 2000;

/**
 * Starts a part of the app that lives in its own chunk and that nothing waits for. If the chunk cannot be downloaded (the network dropped,
 * or a new version replaced the files) that part simply does not start in this visit: no unhandled rejection, no blank page. The next visit tries again.
 */
export function startLater<T>(load: () => Promise<T>, start: (part: T) => unknown): Promise<void> {
  return load().then(start).then(
    () => undefined,
    () => undefined,
  );
}
