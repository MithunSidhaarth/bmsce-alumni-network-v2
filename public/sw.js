// Service worker for the BMSCE Alumni Network. It does two things: makes the
// site installable as an app, and shows push notifications. It does not cache
// pages, so nobody is ever shown stale content.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const link = typeof data.link === "string" ? data.link : "/notifications";
  event.waitUntil(
    self.registration.showNotification(data.title || "BMSCE Alumni Network", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      // One notification per conversation or thread, replaced as it updates.
      tag: link,
      renotify: true,
      data: { link },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.link) || "/", self.location.origin);
  // Only ever open this site, whatever a message says.
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (!("focus" in client)) continue;
        try {
          await client.focus();
          // navigate() rejects for a window this worker does not control
          // (e.g. opened before it was installed); fall back to a new window.
          if ("navigate" in client) await client.navigate(target.href);
          return;
        } catch {
          break;
        }
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
