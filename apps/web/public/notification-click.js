/* Imported by the service worker (vite.config.ts, workbox.importScripts): a tap on a reminder opens its screen, in the window already open when there is one. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const taken = event.notification.data?.taken;
  // «Taken» on the notification: the page that rang it ticks the doses, without being brought to the front. Only a day and a time of the
  // right shape are passed on; the page checks them again. With no window open there is nobody to write, so the tap opens the screen instead.
  if (event.action === "taken" && typeof taken?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(taken.day) && typeof taken?.clock === "string" && /^\d{2}:\d{2}$/.test(taken.clock)) {
    event.waitUntil(
      (async () => {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        if (windows.length > 0) {
          for (const client of windows) client.postMessage({ type: "sinew:take-doses", day: taken.day, clock: taken.clock });
          return;
        }
        await self.clients.openWindow(new URL("/checkin/supplements", self.location.origin).href);
      })(),
    );
    return;
  }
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
