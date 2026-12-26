// A static build must never post model keys to a nonexistent Pages endpoint.
// Both native shells use an in-app catalog and local assets.
export const mobile = ["mobile", "windows"].includes(import.meta.env?.MODE);
export const nativeCatalog = mobile || !!globalThis.cmcompNativeLinks;
export const pages = mobile || import.meta.env?.MODE === "pages";
export const desktop =
  !pages &&
  (typeof location === "undefined" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
export const basePath = import.meta.env?.BASE_URL || "/";

export const inviteBase = () =>
  mobile
    ? import.meta.env.VITE_PUBLIC_APP_URL ||
      "https://lpp12138.github.io/CMComp/"
    : location.origin + basePath;

export let modelProxy = desktop;
export let modelTransportReady;
export function discoverModelTransport() {
  return (modelTransportReady ??= probeModelTransport());
}
async function probeModelTransport() {
  if (!desktop) return;
  // The web client can run without a local companion.
  try {
    const response = await fetch("/api/agent/info", {
      signal: AbortSignal.timeout(1800),
    });
    modelProxy = !!(await response.json()).modelTools;
  } catch {
    modelProxy = false;
  }
}
