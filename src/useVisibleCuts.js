import { useEffect, useRef } from "react";
import { fetchMapCuts } from "./circleSync.js";

// The observer reads only the visible collection. Appending local search
// results must not start a second catalog pagination loop.
export function useVisibleCuts(enabled, booths, reload, scope) {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (!enabled || !globalThis.IntersectionObserver) return;
    const missing = new Map(
      booths
        .filter(
          (b) => (b.sourceId || b.webId) && !b.thumbnailUrl && !b.corporate,
        )
        .map((b) => [b.id, b]),
    );
    if (!missing.size) return;
    const visible = new Set();
    let timer,
      running = false,
      dirty = false,
      failed = false,
      updated = false;
    const ctrl = new AbortController();
    async function collect() {
      if (running) {
        dirty = true;
        return;
      }
      if (failed || document.hidden || ctrl.signal.aborted) return;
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
          days.get(row.day).push(row.space);
        }
        for (const [day, spaces] of days) {
          const result = await fetchMapCuts({
            day,
            spaces,
            signal: ctrl.signal,
            onBatch: () => {
              updated = true;
            },
          });
          if (result.status && result.status !== "ready") {
            failed = true;
            break;
          }
          if (dirty) break;
        }
      } catch {
        failed = true;
      } finally {
        running = false;
        if (ctrl.signal.aborted) return;
        if (updated) {
          updated = false;
          await latest.current?.();
        }
        if (dirty && !failed) {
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
