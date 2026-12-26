import { useEffect, useRef } from "react";
import { fetchMapCuts } from "./circleSync.js";
import { hasCompleteCut } from "./mapCuts.js";

export function missingVisibleCut(b) {
  return !!(
    b &&
    !b.corporate &&
    (b.webId || b.sourceId?.startsWith("C109:")) &&
    !hasCompleteCut(b)
  );
}

// An incomplete AB response can save its first image, triggering a reload
// and a fresh observer. Share a short cooldown across the reader and grids.
const attempts = new Map();
const retryDelays = [30000, 60000];
const cutKey = (b) =>
  JSON.stringify([b.day, b.space, b.id || b.webId || b.sourceId]);

export async function fetchVisibleCuts(rows, options, read = fetchMapCuts) {
  const now = Date.now();
  const pending = new Map();
  for (const b of rows) {
    if (!missingVisibleCut(b)) continue;
    const key = cutKey(b);
    if (now < attempts.get(key)?.until) continue;
    pending.set(key, b.space);
  }
  if (!pending.size) return {};
  let failed = true;
  try {
    const result = await read({
      ...options,
      day: rows[0].day,
      spaces: [...new Set(pending.values())],
    });
    failed =
      result?.missing > 0 || (result?.status && result.status !== "ready");
    return result;
  } finally {
    if (!options.signal?.aborted) {
      for (const key of pending.keys()) {
        const previous = attempts.get(key)?.failures || 0;
        // After exhaustion only a fresh viewport read can start another cycle.
        const next = previous > retryDelays.length ? 1 : previous + 1;
        const failures = failed ? next : 0;
        const delay = retryDelays[failures - 1];
        attempts.delete(key);
        attempts.set(key, {
          until: Date.now() + (delay ?? 30000),
          failures,
        });
      }
      while (attempts.size > 1500)
        attempts.delete(attempts.keys().next().value);
    }
  }
}

// The observer reads only the visible collection. Appending local search
// results must not start a second catalog pagination loop.
export function useVisibleCuts(enabled, booths, reload, scope) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (!enabled || !globalThis.IntersectionObserver) return;
    return observeVisibleCuts(booths, () => latest.current?.(), scope);
  }, [enabled, booths, scope]);
}

export function observeVisibleCuts(booths, reload, scope, read = fetchMapCuts) {
  const missing = new Map();
  for (const b of booths) if (missingVisibleCut(b)) missing.set(b.id, b);
  if (!missing.size) return;
  const observed = new WeakMap();
  const visible = new Set();
  let timer,
    active,
    dirty = false,
    updated = false;
  let disposed = false;
  function nextRetry(row) {
    if (!missingVisibleCut(row)) return;
    const entry = attempts.get(cutKey(row));
    if (entry?.failures && entry.failures <= retryDelays.length)
      return entry.until;
  }
  function wakeForRetry() {
    if (disposed || active || timer != null || document.hidden) return;
    let due = Infinity;
    for (const element of visible) {
      const row = missing.get(element.dataset.cutId);
      due = Math.min(due, nextRetry(row) ?? Infinity);
    }
    if (due !== Infinity)
      timer = setTimeout(() => collect(true), Math.max(0, due - Date.now()));
  }
  async function collect(retrying = false) {
    timer = null;
    if (document.hidden || disposed) return;
    const days = new Map();
    let overlaps = false;
    for (const element of visible) {
      if (!element.isConnected) {
        visible.delete(element);
        observed.delete(element);
        observer.unobserve(element);
        continue;
      }
      const row = missing.get(element.dataset.cutId);
      if (!row || (retrying && nextRetry(row) == null)) continue;
      if (active?.ids.has(row.id)) overlaps = true;
      if (!days.has(row.day)) days.set(row.day, []);
      days.get(row.day).push(row);
    }
    // Keep an overlapping batch, but don't make a new viewport wait for
    // offscreen desks. Some transports settle well after cancellation.
    if (active) {
      if (overlaps) {
        dirty = true;
        return;
      }
      active.ctrl.abort();
    }
    dirty = false;
    const ctrl = new AbortController();

    try {
      for (const rows of days.values()) {
        active = { ctrl, ids: new Set(rows.map((row) => row.id)) };
        const result = await fetchVisibleCuts(
          rows,
          {
            signal: ctrl.signal,
            onBatch: () => {
              if (!ctrl.signal.aborted) updated = true;
            },
          },
          read,
        );
        if (ctrl.signal.aborted) return;
        if (result.status && result.status !== "ready") break;
        if (dirty) break;
      }
    } catch {
      // A failed batch backs off independently of newly visible desks.
    } finally {
      if (ctrl.signal.aborted) return;
      active = null;
      if (updated) {
        updated = false;
        await reload();
      }
      if (!disposed && !active && dirty) {
        dirty = false;
        schedule();
      } else wakeForRetry();
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(collect, 240);
  }
  const observer = new IntersectionObserver((entries) => {
    if (disposed) return;
    let changed = false;
    for (const { target, isIntersecting } of entries) {
      // Entries queued before a virtual row was removed may still arrive.
      if (!observed.has(target) || isIntersecting === visible.has(target))
        continue;
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
      changed = true;
    }
    if (changed) schedule();
  });
  const parent =
    scope?.current || document.querySelector(".directory, .gallery .rows");
  if (!parent) return;
  function track(el) {
    const id = el.dataset.cutId;
    if (!missing.has(id) || observed.has(el)) return;
    observed.set(el, id);
    observer.observe(el);
  }
  function drop(el) {
    if (!observed.delete(el)) return;
    observer.unobserve(el);
    if (visible.delete(el)) schedule();
  }
  function visit(node, action) {
    if (node.nodeType !== 1) return;
    if (node.dataset.cutId != null) action(node);
    else node.querySelectorAll("[data-cut-id]").forEach(action);
  }
  parent.querySelectorAll("[data-cut-id]").forEach(track);
  const changes = new MutationObserver((records) => {
    if (disposed) return;
    for (const record of records) {
      if (record.type === "attributes") {
        const el = record.target;
        if (observed.get(el) !== el.dataset.cutId) drop(el);
        if (parent.contains(el)) track(el);
        continue;
      }
      // An overscan card can leave the DOM without ever intersecting.
      // Leave moved cards alone when they are still in this collection.
      for (const node of record.removedNodes)
        if (!parent.contains(node)) visit(node, drop);
      for (const node of record.addedNodes)
        if (parent.contains(node)) visit(node, track);
    }
  });
  changes.observe(parent, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-cut-id"],
  });
  document.addEventListener("visibilitychange", schedule);
  return () => {
    disposed = true;
    active?.ctrl.abort();
    observer.disconnect();
    changes.disconnect();
    visible.clear();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", schedule);
  };
}
