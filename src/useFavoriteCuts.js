import { useEffect, useRef } from "react";
import { resolveSpace } from "./layout.js";
import { purchasedQuantity } from "./shopping.js";
import {
  fetchVisibleCuts,
  missingVisibleCut,
  repairAttempt,
  repairDelay,
} from "./useVisibleCuts.js";

// The personal catalog itself records progress across restarts. Skip cached
// cuts without opening their object URLs, including on the first idle turn.
export function favoriteGaps(state, day) {
  const orders = new Map();
  for (const item of state?.items || []) {
    if (!orders.has(item.boothId)) orders.set(item.boothId, []);
    orders.get(item.boothId).push(item);
  }
  const groups = [[], [], []];
  for (const row of state?.booths || []) {
    if (!row.marked || !missingVisibleCut(row)) continue;
    const desk = resolveSpace(row.space, row.day);
    if (!desk || desk.corporate) continue;
    const pending = orders
      .get(row.id)
      ?.some((i) => purchasedQuantity(i, row) < i.quantity);
    const rank = row.day !== day ? 2 : pending ? 0 : 1;
    groups[rank].push({ row, block: row.day + "/" + desk.code.slice(0, -2) });
  }
  return groups.flat();
}

// Never perform a directory scan during render. Each idle turn asks the
// normal visible-card reader for one block and rechecks state after commit.
export function recoverFavorites(snapshot, read = fetchVisibleCuts) {
  const tried = new Map();
  const connection = globalThis.navigator?.connection;
  let timer,
    running,
    disposed = false,
    stopped = false,
    delay = 3000;
  function paused() {
    return (
      disposed ||
      stopped ||
      document.hidden ||
      snapshot().paused ||
      globalThis.navigator?.onLine === false ||
      connection?.saveData
    );
  }
  function schedule(wait = delay) {
    clearTimeout(timer);
    if (!paused() && !running)
      timer = setTimeout(run, Math.min(2147483647, wait));
  }
  async function run() {
    if (paused()) return;
    const wait = repairDelay();
    if (wait) return schedule(wait);
    const { state, day } = snapshot();
    const rows = [];
    let selected,
      next = Infinity;
    for (const { row, block } of favoriteGaps(state, day)) {
      if ((tried.get(row.id) || 0) >= 2) continue;
      const attempt = repairAttempt(row);
      if (attempt?.reason) continue;
      const remaining = attempt?.until - Date.now();
      if (remaining > 0) {
        next = Math.min(next, remaining);
        continue;
      }
      selected ??= block;
      if (selected === block) rows.push(row);
      if (rows.length >= 12) break;
    }
    if (!rows.length) {
      if (Number.isFinite(next)) schedule(next);
      return;
    }
    running = new AbortController();
    const { signal } = running;
    let result;
    try {
      result = await read(rows, {
        signal,
        background: running,
        onBatch: (saved) => !disposed && snapshot().publish(saved),
      });
    } catch (error) {
      result = error;
    } finally {
      running = null;
    }
    if (!signal.aborted) {
      const status = result?.status;
      stopped = ["login", "wrongEvent", "paused", "updateExtension"].includes(
        status,
      );
      delay = status === "ready" ? 3000 : Math.min(60000, delay * 2);
      if (!stopped && status !== "limited" && status !== 429)
        for (const row of rows) tried.set(row.id, (tried.get(row.id) || 0) + 1);
    }
    schedule(Math.max(delay, repairDelay()));
  }
  function update() {
    if (paused()) running?.abort();
    schedule();
  }
  function resume() {
    if (!stopped) return;
    stopped = false;
    delay = 3000;
    schedule();
  }
  const listeners = [
    [document, "visibilitychange", update],
    [document, "cmcomp-catalog-resumed", resume],
    [globalThis, "online", update],
    [globalThis, "offline", update],
    [connection, "change", update],
  ];
  for (const [target, event, fn] of listeners)
    target?.addEventListener?.(event, fn);
  schedule();
  return {
    update,
    dispose() {
      disposed = true;
      running?.abort();
      clearTimeout(timer);
      for (const [target, event, fn] of listeners)
        target?.removeEventListener?.(event, fn);
    },
  };
}

export function useFavoriteCuts(enabled, state, day, publish, paused) {
  const latest = useRef();
  latest.current = { state, day, publish, paused };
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
  useEffect(() => worker.current?.update(), [state, day, paused]);
}
