"use strict";

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const { id, userId } = event.notification.data || {};
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(id) || typeof userId !== "string") return;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const support = tabs.find(tab => {
      const url = new URL(tab.url);
      return url.origin === self.location.origin && ["/support", "/support/"].includes(url.pathname);
    });
    if (support) {
      await support.focus();
      support.postMessage({ type: "open-support-chat", id, userId });
    } else {
      const params = new URLSearchParams({ chat: id, owner: userId });
      await self.clients.openWindow("/support/#" + params);
    }
  })());
});
