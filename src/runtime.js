// A static build must never post model keys to a nonexistent Pages endpoint.
export const pages = import.meta.env?.MODE === "pages";
export const desktop =
  !pages &&
  (typeof location === "undefined" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
export const basePath = import.meta.env?.BASE_URL || "/";

export let modelProxy = desktop;
export async function discoverModelTransport() {
  if (!desktop) return;
  // A cached PWA may outlive its local companion or run against a static host.
  try {
    const response = await fetch("/api/agent/info", {
      signal: AbortSignal.timeout(1800),
    });
    modelProxy = !!(await response.json()).modelTools;
  } catch {
    modelProxy = false;
  }
}
