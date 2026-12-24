/* Imported by the service worker (vite.config.ts, workbox.importScripts): a tap on a reminder opens its screen, in the window already open when there is one. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  // Only an address of this app.
  const url = new URL(typeof path === "string" && path.startsWith("/") ? path : "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        try {
          await client.navigate(url.href);
          await client.focus();
          return;
        } catch {
          // A window this worker does not control cannot be moved: try the next one.
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
