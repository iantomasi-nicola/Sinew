/** What the browser says about notifications. `unsupported`: it has none here (an iPad outside the installed app). */
export type Permission = "granted" | "denied" | "default" | "unsupported";

export interface Note {
  readonly title: string;
  readonly body: string;
  /** The same reminder shown twice (two tabs) replaces itself. */
  readonly tag: string;
  /** The screen a tap opens. */
  readonly path: string;
}

/** The port the runner and the screen use: tests hand in their own. */
export interface Notifier {
  permission(): Permission;
  ask(): Promise<Permission>;
  show(note: Note): Promise<boolean>;
}

const supported = (): boolean => typeof Notification !== "undefined" && "serviceWorker" in navigator;

export const browserNotifier: Notifier = {
  permission: () => (supported() ? Notification.permission : "unsupported"),
  ask: async () => (supported() ? Notification.requestPermission() : "unsupported"),
  // Through the service worker: Android refuses `new Notification`, and a tap can then open the screen.
  show: async ({ title, body, tag, path }) => {
    const worker = await navigator.serviceWorker.getRegistration();
    if (worker === undefined) return false;
    await worker.showNotification(title, { body, tag, icon: "/icon-192.png", badge: "/badge-96.png", data: { path } });
    return true;
  },
};
