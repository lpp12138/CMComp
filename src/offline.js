import { eventKey } from "./events.js";
import { basePath } from "./runtime.js";

export const tripImageCache = eventKey("cmcomp-images-v1:" + basePath);

// Read old downloads without creating empty caches on new installations.
export async function readTripImage(url) {
  return globalThis.caches?.match(url, {
    cacheName: tripImageCache,
    ignoreVary: true,
  });
}
