import { eventKey } from "./events.js";
import { basePath } from "./runtime.js";

// Read old downloads without creating empty caches on new installations.
export async function readTripImage(url) {
  return globalThis.caches?.match(url, {
    cacheName: eventKey("cmcomp-images-v1:" + basePath),
    ignoreVary: true,
  });
}
