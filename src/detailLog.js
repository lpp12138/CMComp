import Papa from "papaparse";
import { currentTag, releaseNumber } from "./release.js";

export const detailLimit = 2000;
export const detailKey = "cmcomp.detailLog";
const events = new Set([
  "app.start",
  "app.visible",
  "app.hidden",
  "app.online",
  "app.offline",
  "app.error",
  "app.rejection",
  "log.enabled",
  "catalog.request",
  "page.change",
  "map.open",
  "map.drag",
  "map.checklist",
  "purchase.toggle",
  "purchase.save",
  "purchase.progress",
  "workspace.write",
  "workspace.load",
  "workspace.error",
]);
const numbers = [
  "page",
  "day",
  "count",
  "quantity",
  "purchased",
  "remaining",
  "durationMs",
  "images",
  "links",
  "code",
];
const choices = {
  kind: [
    "artwork",
    "profile",
    "placement",
    "list",
    "sidebar",
    "map",
    "companies",
    "favorites",
  ],
  outcome: [
    "ready",
    "empty",
    "login",
    "wrongEvent",
    "limited",
    "offline",
    "unavailable",
    "partial",
    "cancelled",
    "timeout",
    "failed",
    "idle",
    "paused",
    "loading",
    "other",
  ],
  mode: ["personal", "team"],
  status: ["pending", "queued", "bought", "other"],
  method: ["GET", "POST", "PATCH", "DELETE"],
  resource: ["items", "booths", "team", "other"],
  success: [true, false],
  online: [true, false],
};
const columns = [
  "at",
  "client",
  "release",
  "session",
  "event",
  "ref",
  ...Object.keys(choices),
  ...numbers,
];

function client() {
  if (import.meta.env?.MODE === "windows") return "windows";
  if (globalThis.cmcompNativeLinks) return "macos";
  const os = globalThis.Capacitor?.getPlatform?.();
  return os === "android" || os === "ios" ? os : "web";
}

// Only a session-local ordinal is written. Do not persist the source IDs,
// error text, stacks, request bodies, URLs, credentials or free-form strings.
const references = new Map();
let session;
let epoch = 0;
function resetReferences() {
  epoch++;
  references.clear();
  session = undefined;
}
function row(event, fields) {
  session ??= crypto.getRandomValues(new Uint32Array(2)).join("-");
  const result = {
    at: new Date().toISOString(),
    client: client(),
    release: releaseNumber(currentTag),
    session,
    event,
    online: globalThis.navigator?.onLine,
  };
  for (const key of numbers) {
    const n = fields[key];
    if (Number.isSafeInteger(n) && n >= 0) result[key] = n;
  }
  for (const [key, values] of Object.entries(choices)) {
    if (values.includes(fields[key])) result[key] = fields[key];
  }
  const ref = fields.ref;
  if (typeof ref === "string" && ref && ref.length <= 512) {
    if (!references.has(ref) && references.size < detailLimit)
      references.set(ref, references.size + 1);
    result.ref = references.get(ref);
  }
  return result;
}

let connection;
async function transaction(mode, operation) {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("cmcomp-detail-log", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("events", { autoIncrement: true });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = db.onclose = () => {
        connection = undefined;
        db.close();
      };
      resolve(db);
    };
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  const db = await connection;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("events", mode);
    tx.onabort = () => reject(tx.error);
    const request = operation(tx.objectStore("events"));
    tx.oncomplete = () => resolve(request?.result);
  });
}

export const detailCount = () =>
  transaction("readonly", (store) => store.count());
export const readDetails = () =>
  transaction("readonly", (store) => store.getAll());

export function detailEnabled() {
  try {
    return localStorage.getItem(detailKey) === "1";
  } catch {
    return false;
  }
}

const listeners = new Set();
export function watchDetails(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function notify() {
  for (const listener of listeners) listener();
}
export let detailFailed = false;
export async function clearDetails() {
  resetReferences();
  await transaction("readwrite", (store) => store.clear());
  detailFailed = false;
  notify();
}

export function setDetailEnabled(enabled) {
  if (enabled) {
    localStorage.setItem(detailKey, "1");
    notify();
    return logDetail("log.enabled");
  }
  localStorage.removeItem(detailKey);
  resetReferences();
  notify();
}

// A failed write must never block a purchase or create an unhandled rejection.
export async function logDetail(event, fields = {}) {
  if (!events.has(event) || !detailEnabled()) return;
  try {
    const data = row(event, fields);
    await transaction("readwrite", (store) => {
      const add = store.add(data);
      add.onsuccess = () => {
        if (add.result > detailLimit)
          store.delete(IDBKeyRange.upperBound(add.result - detailLimit));
      };
    });
    detailFailed = false;
  } catch {
    detailFailed = true;
  }
  notify();
}

export function startDetailLog() {
  logDetail("app.start");
  for (const type of ["online", "offline", "error", "unhandledrejection"])
    window.addEventListener(type, () =>
      logDetail(
        type === "unhandledrejection" ? "app.rejection" : "app." + type,
      ),
    );
  document.addEventListener("visibilitychange", () =>
    logDetail(document.hidden ? "app.hidden" : "app.visible"),
  );
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key === detailKey) {
      resetReferences();
      notify();
    }
  });
}

export async function detailCsv() {
  const rows = await readDetails();
  const data = rows.map((entry) => columns.map((key) => entry[key] ?? ""));
  const csv = Papa.unparse({ fields: columns, data }, { escapeFormulae: true });
  return new Blob(["\uFEFF", csv], { type: "text/csv" });
}

// Keep the classification outside each native transport so queueing time is
// included and web/extension reads produce the same diagnostics. Never retain
// a request, user identifier, link or raw error message in the log.
export function logCatalogRequest(body) {
  if (!body || !detailEnabled()) return;
  const kind = requestKind(body);
  const watch = body.action === "watch";
  const started = performance.now();
  const current = epoch;
  return (result, error) => {
    // Clearing or disabling logging also discards in-flight diagnostics.
    if (current !== epoch) return;
    const outcome = catalogOutcome(result, error);
    if (watch && outcome === "ready") return;
    const rows = Array.isArray(result?.rows) ? result.rows : [];
    let images = 0,
      links = 0;
    for (const row of rows) {
      if (Array.isArray(row?.images)) images += row.images.length;
      if (Array.isArray(row?.socialUrls)) links += row.socialUrls.length;
    }
    return logDetail("catalog.request", {
      kind,
      outcome,
      images,
      links,
      durationMs: Math.round(performance.now() - started),
      count: rows.length,
    });
  };
}
function requestKind(body) {
  if (body.action === "companies") return "companies";
  if (body.action === "favorite" || body.action === "refreshFavorites")
    return "favorites";
  if (body.action !== "mapCuts") return "list";
  if (body.profileId) return "profile";
  if (body.lookup || body.query) return "placement";
  if (body.detailCut) return "artwork";
  if (body.visibleCuts || body.repairCuts) return "sidebar";
  return "map";
}
function catalogOutcome(result, error) {
  if (error?.name === "AbortError") return "cancelled";
  if (error?.name === "TimeoutError") return "timeout";
  if (error?.status === 429 || result?.status === 429) return "limited";
  if (error || result?.error || !result) return "failed";
  return choices.outcome.includes(result?.status) ? result.status : "other";
}
