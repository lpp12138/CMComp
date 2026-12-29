import { useEffect, useMemo, useRef } from "react";
import { resolveSpace } from "./layout.js";
import { purchasedQuantity } from "./shopping.js";
import {
  fetchVisibleCuts, missingVisibleCut, repairAttempt, repairDelay,
} from "./useVisibleCuts.js";

// The committed image references are the checkpoint, including after restart.
// Never enumerate the image blobs or enqueue the entire unstarred directory.
export function favoriteGaps(state, day) {
  const orders = new Map();
  for (const item of state?.items || []) {
    if (!orders.has(item.boothId)) orders.set(item.boothId, []);
    orders.get(item.boothId).push(item);
  }
  const gaps = [];
  for (const row of state?.booths || []) {
    if (!row.marked || !missingVisibleCut(row)) continue;
    const desk = resolveSpace(row.space, row.day);
    if (!desk || desk.corporate) continue;
    const pending = orders.get(row.id)?.some(i => purchasedQuantity(i, row) < i.quantity);
    gaps.push({
      row, block: row.day + "/" + desk.code.slice(0, -2),
      rank: row.day !== day ? 2 : pending ? 0 : 1,
    });
  }
  return gaps.sort((a, b) => a.rank - b.rank);
}

// A single block per turn avoids a chain of fallback navigations ahead of
// map gestures. A failed desk gets a bounded retry, never a polling loop.
export function recoverFavorites(snapshot, read = fetchVisibleCuts) {
  const tried = new Map();
  let backoff = 0;
  let timer, controller, disposed = false, stopped = false;
  function schedule(delay = 3000) {
    clearTimeout(timer);
    if (!disposed && !controller && !document.hidden && !stopped && snapshot().gaps.length)
      timer = setTimeout(run, Math.min(2147483647, delay));
  }
  async function run() {
    const { gaps, paused } = snapshot();
    if (disposed || document.hidden || stopped) return;
    if (paused || navigator.onLine === false || navigator.connection?.saveData) return;
    const wait = repairDelay();
    if (wait) return schedule(wait);
    const rows = [];
    let selected, next = Infinity;
    for (const { row, block } of gaps) {
      if ((tried.get(row.id) || 0) >= 2) continue;
      const attempt = repairAttempt(row);
      if (attempt?.reason) continue;
      const delay = attempt?.until - Date.now();
      if (delay > 0) {
        next = Math.min(next, delay);
        continue;
      }
      selected ??= block;
      if (block === selected) rows.push(row);
      if (rows.length === 12) break;
    }
    if (!rows.length) {
      if (Number.isFinite(next)) schedule(next);
      return;
    }
    controller = new AbortController();
    const { signal } = controller;
    let result;
    try {
      result = await read(rows, {
        signal,
        background: controller,
        onBatch: saved => snapshot().publish(saved),
      });
    } catch (error) {
      result = error;
    } finally {
      controller = null;
    }
    if (!signal.aborted) {
      const status = result?.status;
      backoff = status === "ready" ? 0 : Math.min(60000, (backoff || 3000) * 2);
      if (["login", "wrongEvent", "paused", "updateExtension"].includes(status)) stopped = true;
      else if (status !== "limited" && status !== 429)
        for (const row of rows) tried.set(row.id, (tried.get(row.id) || 0) + 1);
    }
    schedule(Math.max(3000, backoff, repairDelay()));
  }
  function visibility() {
    if (document.hidden) controller?.abort();
    schedule();
  }
  function resume() {
    if (!stopped) return;
    stopped = false;
    schedule();
  }
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("cmcomp-catalog-resumed", resume);
  globalThis.addEventListener?.("online", visibility);
  schedule();
  return {
    update: () => schedule(),
    dispose() {
      disposed = true;
      controller?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("cmcomp-catalog-resumed", resume);
      globalThis.removeEventListener?.("online", visibility);
    },
  };
}

export function useFavoriteCuts(enabled, state, day, publish, paused) {
  const gaps = useMemo(() => enabled ? favoriteGaps(state, day) : [], [enabled, state, day]);
  const latest = useRef();
  latest.current = { gaps, publish, paused };
  const worker = useRef();
  useEffect(() => {
    if (!enabled) return;
    const session = recoverFavorites(() => latest.current);
    worker.current = session;
    return () => {
      session.dispose();
      worker.current = null;
    };
  }, [enabled]);
  useEffect(() => worker.current?.update(), [gaps, paused]);
}
