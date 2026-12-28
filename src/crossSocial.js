import { modelProxy, modelTransportReady } from "./runtime.js";
import { pixivProfileId } from "./social.js";

function handles(links, platform) {
  const pattern =
    platform === "x"
      ? /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/?(?:[?#].*)?$/i
      : /^https?:\/\/(?:www\.)?skeb\.jp\/@([a-z0-9_]{1,15})\/?(?:[?#].*)?$/i;
  return new Map(
    links.flatMap((href) => {
      const user = typeof href === "string" && href.match(pattern)?.[1];
      if (
        !user ||
        (platform === "x" &&
          /^(home|i|search|explore|login|intent|share|messages|settings|compose|hashtag|notifications)$/i.test(
            user,
          ))
      )
        return [];
      return [[user.toLowerCase(), user]];
    }),
  );
}

let retryXAt = 0;

// Resolve only accounts explicitly linked by the current circle. A name,
// display label, shop URL or work ID by itself is never proof of identity.
export async function crossSocial({ links, current, request, signal, force }) {
  const found = [];
  const ids = new Set(links.map(pixivProfileId).filter(Boolean));
  const knownX = handles(current, "x");
  const knownSkeb = handles(current, "skeb");
  if (knownX.size && knownSkeb.size && !force) return found;
  const directX = handles(links, "x");
  const profiles = new Set(
    [...current, ...links].map(pixivProfileId).filter(Boolean),
  );
  if (
    profiles.size > 1 ||
    knownX.size > 1 ||
    knownSkeb.size > 1 ||
    directX.size > 1
  )
    return found;
  if (ids.size === 1 && modelTransportReady) {
    await modelTransportReady;
    signal?.throwIfAborted();
  }
  if (ids.size === 1 && modelProxy) {
    const [pixivId] = ids;
    const result = await request("public-profile", { pixivId }, signal);
    signal?.throwIfAborted();
    const authors = handles(result.links || [], "x");
    const accounts = handles(result.links || [], "skeb");
    if (authors.size > 1 || accounts.size > 1) return [];
    const [author] = authors.keys();
    if (author && knownX.size && !knownX.has(author)) return [];
    if (author && !knownX.size)
      found.push("https://x.com/" + authors.get(author));
    if (!knownSkeb.size && accounts.size)
      found.push("https://skeb.jp/@" + accounts.values().next().value);
  }
  // The native X profile reader stays detached, even on sign-in failure.
  // Only use it for an explicit X link, never a guessed handle.
  if (
    globalThis.cmcompProfileLinks === true &&
    directX.size === 1 &&
    !knownSkeb.size &&
    !handles(found, "skeb").size
  ) {
    const [handle] = directX.keys();
    if (knownX.size !== 1 || !knownX.has(handle)) return found;
    if (!force && Date.now() < retryXAt) return found;
    let data;
    try {
      data = await request(
        "profile-links",
        { handle },
        signal ?? AbortSignal.timeout(8000),
      );
      if (data.stage === "login") throw Error("x-login");
      retryXAt = 0;
    } catch (error) {
      signal?.throwIfAborted();
      if (
        error.name === "TimeoutError" ||
        /blocked|login|rate.limit/i.test(error.message)
      )
        retryXAt = Date.now() + 60000;
      throw error;
    }
    signal?.throwIfAborted();
    const urls = data.profileLinks || [];
    const skeb = handles(urls, "skeb");
    if (skeb.has(handle)) found.push("https://skeb.jp/@" + skeb.get(handle));
    const profiles = new Set(urls.map(pixivProfileId).filter(Boolean));
    if (profiles.size === 1 && !current.some(pixivProfileId))
      found.push("https://www.pixiv.net/users/" + [...profiles][0]);
  }
  return found;
}

// Some native bridges acknowledge cancellation only after draining their
// queue. Let the UI retry immediately and ignore a late response.
export function timedSocialRequest(request, seconds) {
  return async (route, body, signal) => {
    signal.throwIfAborted();
    // Keep the catalog connector's own limits unless the user overrides them.
    const wait = seconds || (route === "webcatalog" ? 0 : 8);
    if (!wait) return request(route, body, signal);
    const timer = new AbortController();
    const deadline = setTimeout(
      () => timer.abort(new DOMException("Timeout", "TimeoutError")),
      wait * 1000,
    );
    const limit = AbortSignal.any([signal, timer.signal]);
    let stop;
    const cancelled = new Promise((_, reject) => {
      stop = () => reject(limit.reason);
      limit.addEventListener("abort", stop, { once: true });
    });
    try {
      const data =
        seconds && route === "public-profile"
          ? { ...body, timeoutSeconds: seconds }
          : body;
      return await Promise.race([cancelled, request(route, data, limit)]);
    } finally {
      clearTimeout(deadline);
      limit.removeEventListener("abort", stop);
    }
  };
}
