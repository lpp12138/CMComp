// Browsers with an existing registration still fetch this URL on update.
// Retire only this installation's shell without reloading any open forms.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil(retire());
});

async function retire() {
  const path = new URL(self.registration.scope).pathname;
  let keys;
  try {
    keys = await caches.keys();
  } catch {
    // Storage may be disabled. The obsolete worker must still retire.
    keys = [];
  }
  const retry = [];
  for (const key of keys) {
    if (
      key.startsWith("cmcomp-shell-" + path + ":") ||
      (path === "/" && /^cmcomp-shell-[0-9a-f]{12}$/.test(key))
    ) {
      try {
        await caches.delete(key);
      } catch {
        retry.push(key);
      }
    }
  }
  // Retry transient failures once, after all other shells have been handled.
  await Promise.allSettled(retry.map(async (key) => caches.delete(key)));
  await self.registration.unregister();
}
