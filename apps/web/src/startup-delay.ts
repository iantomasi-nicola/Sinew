/**
 * How long what the first screen does not need waits after the page has loaded (service worker, sync, reminders, the message for a screen
 * that cannot be downloaded). The first screen is drawn in that time: these files and their start-up work would otherwise compete with it for
 * the connection and the thread, and about a fifth of what loads before the first content was them.
 */
export const AFTER_FIRST_SCREEN_MS = 2000;
