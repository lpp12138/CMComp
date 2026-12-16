// Browsers with an existing registration still fetch this URL on update.
// Retire only this installation's shell without reloading any open forms.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil(retire());
});

async function retire() {
  const path = new URL(self.registration.scope).pathname;
  try {
    for (const key of await caches.keys()) {
      if (
        key.startsWith("cmcomp-shell-" + path + ":") ||
        (path === "/" && /^cmcomp-shell-[0-9a-f]{12}$/.test(key))
      )
        await caches.delete(key);
    }
  } finally {
    await self.registration.unregister();
  }
}
