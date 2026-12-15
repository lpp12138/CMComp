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
export async function fetchVisibleCuts(rows, options, read = fetchMapCuts) {
  const now = Date.now();
  const pending = new Map();
  for (const b of rows) {
    if (!missingVisibleCut(b)) continue;
    const key = JSON.stringify([b.day, b.space, b.id || b.webId || b.sourceId]);
    if (now < attempts.get(key)) continue;
    pending.set(key, b.space);
  }
  if (!pending.size) return {};
  try {
    return await read({
      ...options,
      day: rows[0].day,
      spaces: [...new Set(pending.values())],
    });
  } finally {
    if (!options.signal?.aborted) {
      const until = Date.now() + 30000;
      for (const key of pending.keys()) {
        attempts.delete(key);
        attempts.set(key, until);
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
    const missing = new Map(
      booths.filter(missingVisibleCut).map((b) => [b.id, b]),
    );
    if (!missing.size) return;
    const visible = new Set();
    let timer,
      running = false,
      dirty = false,
      updated = false;
    const ctrl = new AbortController();
    async function collect() {
      if (running) {
        dirty = true;
        return;
      }
      if (document.hidden || ctrl.signal.aborted) return;
      running = true;
      try {
        const days = new Map();
        for (const element of visible) {
          if (!element.isConnected) {
            visible.delete(element);
            observer.unobserve(element);
            continue;
          }
          const row = missing.get(element.dataset.cutId);
          if (!row) continue;
          if (!days.has(row.day)) days.set(row.day, []);
          days.get(row.day).push(row);
        }
        for (const rows of days.values()) {
          const result = await fetchVisibleCuts(rows, {
            signal: ctrl.signal,
            onBatch: () => {
              updated = true;
            },
          });
          if (result.status && result.status !== "ready") break;
          if (dirty) break;
        }
      } catch {
        // A failed batch backs off independently of newly visible desks.
      } finally {
        running = false;
        if (ctrl.signal.aborted) return;
        if (updated) {
          updated = false;
          await latest.current?.();
        }
        if (dirty) {
          dirty = false;
          schedule();
        }
      }
    }
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(collect, 240);
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      schedule();
    });
    const parent =
      scope?.current || document.querySelector(".directory, .gallery .rows");
    if (!parent) return;
    parent.querySelectorAll("[data-cut-id]").forEach((el) => {
      if (missing.has(el.dataset.cutId)) observer.observe(el);
    });
    const changes = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (missing.has(node.dataset?.cutId)) observer.observe(node);
          node.querySelectorAll("[data-cut-id]").forEach((el) => {
            if (missing.has(el.dataset.cutId)) observer.observe(el);
          });
        }
    });
    changes.observe(parent, { childList: true, subtree: true });
    document.addEventListener("visibilitychange", schedule);
    return () => {
      ctrl.abort();
      observer.disconnect();
      changes.disconnect();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [enabled, booths, scope]);
}
