import { packKeys } from "./offline.js";

// A refresh can fail while the previous image is still available. Conversely,
// a successful download may disappear before the pack is checked.
export async function offlineCompletion(links, downloadFailures, signal) {
  signal?.throwIfAborted();
  const saved = new Set(await packKeys());
  signal?.throwIfAborted();
  const failures = new Set();
  for (const url of links) {
    if (!saved.has(url) || downloadFailures?.has(url)) failures.add(url);
  }
  return { saved, failures };
}
