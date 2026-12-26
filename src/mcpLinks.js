import { safePackUrl } from "./offline.js";

// Fragments may carry OAuth redirects. Path-based routes must be checked
// after decoding as well, including an escaped slash before the route name.
function privateRoute(url) {
  let path = url.pathname;
  let hash = url.hash;
  if (path.includes("%") || hash.includes("%")) {
    try {
      path = decodeURIComponent(path);
      hash = decodeURIComponent(hash);
    } catch {
      return true;
    }
  }
  if (/\/api(?:\/|$)/i.test(path)) return true;
  if (/^\/media(?:\/|$)/i.test(path) && url.hostname !== "pbs.twimg.com")
    return true;
  if (
    /[#?&;][^#?&;=]*(?:token|secret|password|signature|credential|auth(?:orization)?|session(?:_?id)?|jwt|sign?|key)=/i.test(
      hash,
    )
  )
    return true;
  if (/[#?&;]code=/i.test(hash)) return true;
  for (const key of url.searchParams.keys()) {
    if (/^(?:session(?:id|_id)?|jwt|authkey|sign|code)$/i.test(key)) return true;
  }
  return false;
}

// Do not export uploads, the app's own URLs, LAN addresses or signed links.
// Public image hosts such as pbs.twimg.com also use /media/ for their CDN.
export function publicLink(value) {
  if (typeof value !== "string" || value.length > 2048) return;
  const url = URL.parse(value);
  if (!safePackUrl(url) || url.href.length > 2048) return;
  const host = url.hostname.replace(/\.+$/, "");
  if (
    !host.includes(".") ||
    /(?:^|\.)(?:localhost|local|lan|home|internal|home\.arpa)$/.test(host) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host === globalThis.location?.hostname?.replace(/\.+$/, "") ||
    privateRoute(url)
  )
    return;
  return url.href;
}
