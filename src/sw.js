// Cache names include the registration path so Pages projects on the same
// origin can update independently. Shell entries are always relative to it.
const scope = new URL(self.registration.scope);
const shell = new Set(__SHELL__.map((path) => new URL(path, scope).href));
const index = new URL("index.html", scope).href;
const prefix = "cmcomp-shell-" + scope.pathname + ":";
const version = prefix + __BUILD__;
const media = "cmcomp-images-v1:" + scope.pathname;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(
        [...shell].map((url) => new Request(url, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        const legacy =
          scope.pathname === "/" && /^cmcomp-shell-[0-9a-f]{12}$/.test(name);
        if (legacy || (name.startsWith(prefix) && name !== version))
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

const seasons = new Map();
self.addEventListener("message", (e) => {
  if (e.source?.id && ["C109", "C110"].includes(e.data?.season))
    seasons.set(e.source.id, e.data.season);
  const known = [...seasons.keys()];
  e.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
      const live = new Set(clients.map((c) => c.id));
      for (const id of known) if (!live.has(id)) seasons.delete(id);
    }),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    request.headers.has("authorization") ||
    request.headers.has("range")
  )
    return;
  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol) || /(^|\/)api\//.test(url.pathname))
    return;
  // A trip download stores individual image responses explicitly. Never
  // intercept the corresponding link, model or API requests as an image.
  if (request.destination === "image" && !shell.has(url.href)) {
    event.respondWith(
      (async () => {
        let season = seasons.get(event.clientId);
        if (!season && event.clientId) {
          const client = await self.clients.get(event.clientId);
          if (client) season = new URL(client.url).searchParams.get("event");
        }
        const cached = await caches
          .match(request, {
            cacheName: media + (season === "C110" ? ".C110" : ""),
            ignoreVary: true,
          })
          .catch(() => null);
        if (cached && (cached.type !== "opaque" || request.mode === "no-cors"))
          return cached;
        if (url.href.startsWith(scope.href + ".cmcomp-probe-"))
          return Response.error();
        return fetch(request);
      })(),
    );
    return;
  }
  if (url.origin !== scope.origin) return;
  // The query string of an invitation is never saved in Cache Storage.
  url.search = "";
  const file = url.href === scope.href ? index : url.href;
  if (!shell.has(file)) return;
  event.respondWith(
    (async () => {
      if (file === index) {
        try {
          const response = await fetch(request);
          if (response.ok) return response;
        } catch {}
      }
      return (
        (await caches.match(file, { cacheName: version })) || fetch(request)
      );
    })(),
  );
});
