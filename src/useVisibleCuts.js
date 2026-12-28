import { useEffect, useRef } from "react";
import { fetchMapCuts } from "./circleSync.js";
import { setCutState } from "./cutState.js";
import { resolveSpace } from "./layout.js";
import { hasCompleteCut } from "./mapCuts.js";

export function missingVisibleCut(b) {
  return !!(
    b &&
    !b.corporate &&
    (b.webId || b.sourceId?.startsWith("C109:")) &&
    !hasCompleteCut(b)
  );
}

// Share deadlines with the reader, including across partial AB saves.
const attempts = new Map();
const retryDelays = [1000, 3000, 8000];
let limitedUntil = 0;
const cutKey = (b) =>
  JSON.stringify([b.day, b.space, b.id || b.webId || b.sourceId]);

function stopped(result) {
  return (
    ["login", "wrongEvent", "paused"].includes(result?.status) ||
    /请.*登录/.test(result?.message || "")
  );
}

function noteResult(pending, result, failed, isCurrent) {
  const now = Date.now();
  const message = result?.message || "";
  const status = result?.status;
  const limited =
    status === "limited" || status === 429 || /限流|\b429\b/.test(message);
  if (limited) {
    globalThis.cmcompCount?.("cutLimited");
    const retry = String(
      result?.retryAfter ?? message.match(/请在 (\d+) 秒后/)?.[1] ?? "",
    );
    const until = /^\d+$/.test(retry)
      ? now + Number(retry) * 1000
      : Date.parse(retry);
    limitedUntil = Math.max(
      limitedUntil,
      Number.isFinite(until) && until > now ? until : now + 60000,
    );
  }
  const stop = stopped(result);
  const missing = result?.missingSpaces && new Set(result.missingSpaces);
  for (const [key, row] of pending) {
    if (isCurrent && !isCurrent(row)) continue;
    const desk = missing && resolveSpace(row.space, row.day)?.code;
    const invalid = missing && !desk;
    const incomplete = missing
      ? invalid || missing.has(desk)
      : failed || result?.missing > 0 || (status && status !== "ready");
    const previous = attempts.get(key)?.failures || 0;
    // An exhausted card can start another cycle only on a fresh viewport read.
    const failures = !incomplete
      ? 0
      : stop || invalid
        ? retryDelays.length + 1
        : previous > retryDelays.length
          ? 1
          : previous + 1;
    const delay = retryDelays[failures - 1] ?? 30000;
    attempts.delete(key);
    attempts.set(key, {
      until: limited ? limitedUntil : now + delay,
      failures,
      cutRetry:
        failures > 0 &&
        failures <= retryDelays.length &&
        !limited &&
        status !== "idle",
    });
  }
  while (attempts.size > 1500) attempts.delete(attempts.keys().next().value);
}

export async function fetchVisibleCuts(rows, options, read = fetchMapCuts) {
  const now = Date.now();
  if (now < limitedUntil) return { status: "limited" };
  limitedUntil = 0;
  const pending = new Map();
  let cutRetry = false;
  for (const b of rows) {
    if (!missingVisibleCut(b)) continue;
    const key = cutKey(b);
    const attempt = attempts.get(key);
    if (now < attempt?.until) continue;
    if (attempt?.cutRetry) cutRetry = true;
    pending.set(key, b);
  }
  if (!pending.size) return {};
  const targets = [...pending.values()];
  globalThis.cmcompCount?.("cutRequested", targets.length);
  if (cutRetry) globalThis.cmcompCount?.("cutRetry", targets.length);
  try {
    const result = await read({
      ...options,
      day: targets[0].day,
      spaces: [...new Set(targets.map((b) => b.space))],
      targets,
      visibleCuts: true,
      cutRetry,
    });
    if (!options.signal?.aborted)
      noteResult(pending, result, false, options.isCurrent);
    else globalThis.cmcompCount?.("cutCancelled");
    if (!options.signal?.aborted && result?.missing)
      globalThis.cmcompCount?.("cutMissing", result.missing);
    return result;
  } catch (error) {
    globalThis.cmcompCount?.(options.signal?.aborted ? "cutCancelled" : "cutFailed");
    if (!options.signal?.aborted)
      noteResult(pending, error, true, options.isCurrent);
    throw error;
  }
}

const collection = (scope) =>
  scope?.current || document.querySelector(".directory, .gallery .rows");

// A successful block can update booths before the other blocks arrive.
// Reconcile the mounted cards without cancelling the active request.
export function useVisibleCuts(
  enabled,
  booths,
  reload,
  scope,
  recentLookup = false,
) {
  const latest = useRef(reload);
  latest.current = reload;
  const session = useRef();
  useEffect(() => {
    if (!enabled || !globalThis.IntersectionObserver) return;
    const parent = collection(scope);
    if (parent !== session.current?.parent) {
      session.current?.();
      session.current = parent
        ? observeVisibleCuts(booths, (saved) => latest.current?.(saved), {
            current: parent,
            // The explicit placement lookup already requested these desks.
            // Give a missing cut the same grace period as a first miss.
            notBefore: recentLookup ? Date.now() + retryDelays[0] : 0,
          })
        : undefined;
    } else session.current?.update(booths);
  }, [enabled, booths, scope, recentLookup]);
  useEffect(
    () => () => {
      session.current?.();
      session.current = undefined;
    },
    [enabled, scope, recentLookup],
  );
}

export function observeVisibleCuts(booths, reload, scope, read = fetchMapCuts) {
  const parent = collection(scope);
  if (!parent) return;
  const byId = new Map();
  const observed = new Map();
  const nearby = new Set();
  let timer,
    retryTimer,
    active,
    dirty = false,
    disposed = false;

  function isCurrent(row) {
    for (const el of nearby) if (observed.get(el) === row.id) return true;
    return false;
  }

  function refresh(el) {
    const row = byId.get(observed.get(el));
    if (!row) return;
    const attempt = attempts.get(cutKey(row));
    const state =
      limitedUntil > Date.now()
        ? "limited"
        : active?.ids.has(row.id)
          ? "loading"
          : attempt?.failures > retryDelays.length
            ? "unavailable"
            : attempt?.failures
              ? "retry"
              : "pending";
    setCutState(el, state);
  }

  function wakeForRetry() {
    if (disposed || active || timer != null || document.hidden) return;
    let due = Infinity;
    for (const element of nearby) {
      refresh(element);
      const row = byId.get(observed.get(element));
      if (!missingVisibleCut(row)) continue;
      const entry = attempts.get(cutKey(row));
      if (entry?.failures && entry.failures <= retryDelays.length)
        due = Math.min(due, entry.until);
    }
    if (limitedUntil > Date.now()) due = limitedUntil;
    if (due !== Infinity)
      retryTimer = setTimeout(
        () => collect(true),
        Math.min(2147483647, Math.max(0, due - Date.now())),
      );
  }

  async function collect(retrying = false) {
    timer = retryTimer = null;
    if (document.hidden || disposed) return;
    const firstReads = new Map();
    const retries = new Map();
    const ordered = [];
    let overlaps = false;
    for (const element of nearby) {
      if (!element.isConnected) {
        drop(element);
        continue;
      }
      const row = byId.get(observed.get(element));
      if (!missingVisibleCut(row)) continue;
      if (active?.ids.has(row.id)) overlaps = true;
      const entry = attempts.get(cutKey(row));
      if (
        entry?.until > Date.now() ||
        (retrying &&
          entry &&
          (!entry.failures || entry.failures > retryDelays.length))
      )
        continue;
      // One expanded observer keeps nearby reads alive. Prioritize actual
      // viewport cards, then the closest prefetch candidates on either side.
      const rect = element.getBoundingClientRect?.();
      const distance = rect
        ? Math.max(0, -rect.bottom, rect.top - innerHeight)
        : 0;
      ordered.push({ row, distance, retry: !!entry?.cutRetry });
    }
    if (active) {
      // Only a slow retry yields to a newly visible first read. Normal
      // requests can finish while their cards stay inside the prefetch halo.
      const urgent =
        active.retry &&
        ordered.some(({ distance, retry }) => !distance && !retry);
      if (overlaps && !urgent) {
        dirty = true;
        return;
      }
      active.ctrl.abort();
    }
    dirty = false;
    const ctrl = new AbortController();
    // Do not turn an entire screen into slow per-block repairs just
    // because a single desk is due for another attempt.
    for (const { row, retry } of ordered.sort(
      (a, b) => a.distance - b.distance,
    )) {
      const days = retry ? retries : firstReads;
      if (!days.has(row.day)) days.set(row.day, { rows: [], retry });
      days.get(row.day).rows.push(row);
    }
    const batches = [...firstReads.values(), ...retries.values()];
    let failure;
    try {
      while (batches.length) {
        const { rows, retry } = batches.shift();
        active = {
          ctrl,
          ids: new Set(rows.map((row) => row.id)),
          retry,
        };
        nearby.forEach(refresh);
        const result = await fetchVisibleCuts(
          rows,
          {
            signal: ctrl.signal,
            isCurrent,
            onBatch: (saved) => {
              // A viewport move may cancel the network read during the
              // IndexedDB commit. Still publish a committed patch in this view.
              if (!disposed && (!ctrl.signal.aborted || saved))
                return reload(saved);
            },
          },
          read,
        );
        if (ctrl.signal.aborted) return;
        if (result.status && result.status !== "ready") {
          failure = result;
          break;
        }
        if (dirty) break;
      }
    } catch (error) {
      failure = error;
    } finally {
      if (ctrl.signal.aborted) return;
      // A signed-out or manually closed reader cannot service the next
      // day either. Its unstarted cards must leave the pending state.
      if (batches.length && stopped(failure)) {
        const waiting = batches.flatMap(({ rows }) =>
          rows.map((row) => [cutKey(row), row]),
        );
        noteResult(waiting, { status: "paused" }, true, isCurrent);
      }
      active = null;
      if (dirty) schedule();
      else wakeForRetry();
    }
  }

  function schedule() {
    // Throttle instead of resetting a trailing debounce on every scroll.
    if (disposed || timer != null) return;
    clearTimeout(retryTimer);
    timer = setTimeout(
      collect,
      Math.max(100, (scope?.notBefore || 0) - Date.now()),
    );
  }
  const margin = globalThis.navigator?.connection?.saveData
    ? 0
    : globalThis.innerHeight || 0;
  const observer = new IntersectionObserver(
    (entries) => {
      if (disposed) return;
      for (const { target, isIntersecting } of entries) {
        if (!observed.has(target) || isIntersecting === nearby.has(target))
          continue;
        if (isIntersecting) nearby.add(target);
        else nearby.delete(target);
        schedule();
      }
    },
    { rootMargin: margin + "px 0px" },
  );
  function track(el) {
    const id = el.dataset.cutId;
    if (observed.has(el) || !missingVisibleCut(byId.get(id))) return;
    observed.set(el, id);
    refresh(el);
    observer.observe(el);
  }
  function drop(el) {
    if (!observed.delete(el)) return;
    setCutState(el);
    observer.unobserve(el);
    if (nearby.delete(el)) schedule();
  }
  function update(rows) {
    // Normalizing a desk can be expensive. Check it only for mounted cards.
    byId.clear();
    for (const b of rows) byId.set(b.id, b);
    for (const [el, id] of observed)
      if (id !== el.dataset.cutId || !missingVisibleCut(byId.get(id))) drop(el);
    if (byId.size) parent.querySelectorAll("[data-cut-id]").forEach(track);
  }
  function visit(node, action) {
    if (node.nodeType !== 1) return;
    if (node.dataset.cutId != null) action(node);
    else node.querySelectorAll("[data-cut-id]").forEach(action);
  }
  update(booths);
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
  function dispose() {
    disposed = true;
    active?.ctrl.abort();
    observer.disconnect();
    changes.disconnect();
    nearby.clear();
    for (const element of observed.keys()) setCutState(element);
    observed.clear();
    clearTimeout(timer);
    clearTimeout(retryTimer);
    document.removeEventListener("visibilitychange", schedule);
  }
  return Object.assign(dispose, { update, parent });
}
